import { createDatabase } from './db';
import { publishDueStories } from './publishing';
import { sendDueDigests } from './digests';
import type { Bindings } from './env';
import { logError, logEvent } from './observability';

export type CachedContent = { body: string; contentType: string; expiresAt: number; generation: string };
const maximumEntries = 200;
const maximumBodyBytes = 128 * 1024;

const cacheKey = async (value: string) => {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return `cache:${Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
};

// One persistent coordinator shares cached public reads across locations and
// remembers the next publication without polling Postgres when there is no work.
export class DatabaseCoordinator {
  private initialization?: Promise<void>;
  private scheduledRun: Promise<void> = Promise.resolve();
  constructor(
    private state: DurableObjectState,
    private env: Bindings,
    private databaseFactory = createDatabase
  ) {}

  async fetch(request: Request): Promise<Response> {
    this.initialization ||= this.state.storage.transaction(async (storage) => {
      if (await storage.get('initialized')) return;
      // Discover schedules created before this release once, without waiting
      // for the next daily reconciliation. Subsequent cold starts do not poll.
      await storage.setAlarm(Date.now() + 60_000);
      await storage.put('initialized', true);
    });
    await this.initialization;
    const url = new URL(request.url);
    if (url.pathname === '/cache' && request.method === 'GET') {
      const key = await cacheKey(url.searchParams.get('key') || '');
      const values = await this.state.storage.get<CachedContent | string>(['generation', key]);
      const generation = (values.get('generation') as string | undefined) || '0';
      const entry = values.get(key) as CachedContent | undefined;
      if (entry && entry.generation === generation && entry.expiresAt > Date.now()) {
        return new Response(entry.body, { headers: { 'Content-Type': entry.contentType, 'X-Cache': 'HIT' } });
      }
      return new Response(null, { status: 204, headers: { 'X-Cache-Generation': generation } });
    }
    if (url.pathname === '/cache' && request.method === 'PUT') {
      const { key, entry } = await request.json<{ key: string; entry: CachedContent }>();
      if (new TextEncoder().encode(entry.body).byteLength > maximumBodyBytes) {
        return new Response(null, { status: 413 });
      }
      const hashed = await cacheKey(key);
      await this.state.storage.transaction(async (storage) => {
        const generation = (await storage.get<string>('generation')) || '0';
        // A read started before a mutation must never repopulate the new cache.
        if (entry.generation !== generation) return;
        const entries = await storage.list({ prefix: 'cache:', limit: maximumEntries });
        if (entries.size >= maximumEntries && !entries.has(hashed)) {
          await storage.delete(entries.keys().next().value!);
        }
        await storage.put(hashed, entry);
      });
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/invalidate' && request.method === 'POST') {
      await this.invalidate();
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/schedule' && request.method === 'POST') {
      const { dueAt } = await request.json<{ dueAt: number }>();
      if (!Number.isFinite(dueAt)) return new Response('Invalid schedule', { status: 400 });
      await this.schedule(dueAt);
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/reconcile' && request.method === 'POST') {
      await this.queueScheduledWork(true);
      return new Response(null, { status: 204 });
    }
    return new Response('Not found', { status: 404 });
  }

  private async invalidate() {
    await this.state.storage.put('generation', crypto.randomUUID());
  }

  private async schedule(dueAt: number) {
    await this.state.storage.transaction(async (storage) => {
      const alarm = await storage.getAlarm();
      const next = Math.max(Date.now() + 1000, dueAt);
      if (alarm === null || alarm <= Date.now() || next < alarm) await storage.setAlarm(next);
    });
  }

  private async runScheduledWork(includeDigests: boolean) {
    const prisma = this.databaseFactory(this.env.DATABASE_URL);
    try {
      const published = await publishDueStories(prisma);
      if (published) await this.invalidate();
      if (includeDigests) await sendDueDigests(prisma, this.env);
      const next = await prisma.post.findFirst({
        where: { published: false, scheduledAt: { not: null } },
        orderBy: { scheduledAt: 'asc' },
        select: { scheduledAt: true }
      });
      if (next?.scheduledAt) await this.schedule(next.scheduledAt.getTime());
      logEvent('scheduled_work_completed', { published, includeDigests, nextDueAt: next?.scheduledAt });
    } catch (error) {
      // Also invalidate partially completed publication runs and retry after
      // outages; do not turn a failed query into rapid quota-consuming polling.
      await this.invalidate();
      await this.schedule(Date.now() + 60 * 60 * 1000);
      throw error;
    } finally {
      await prisma.$disconnect();
    }
  }

  private queueScheduledWork(includeDigests: boolean) {
    // Alarm and reconciliation requests may overlap while awaiting Postgres.
    // Serialize jobs without blocking unrelated cache reads on the object.
    const run = this.scheduledRun.catch(() => {}).then(() => this.runScheduledWork(includeDigests));
    this.scheduledRun = run;
    return run;
  }

  async alarm() {
    try {
      await this.queueScheduledWork(false);
    } catch (error) {
      // runScheduledWork persisted an hourly retry. Avoid the platform's
      // immediate alarm retries repeatedly waking an unavailable database.
      logError('publication_alarm_failed', error);
    }
  }
}

export const coordinatorRequest = (
  env: Pick<Bindings, 'DATABASE_COORDINATOR'>,
  path: string,
  init?: RequestInit
) => {
  const namespace = env.DATABASE_COORDINATOR;
  return namespace
    .get(namespace.idFromName('database-coordinator-v1'))
    .fetch(`https://coordinator${path}`, init);
};

export const schedulePublication = async (env: Pick<Bindings, 'DATABASE_COORDINATOR'>, dueAt: number) => {
  const response = await coordinatorRequest(env, '/schedule', {
    method: 'POST',
    body: JSON.stringify({ dueAt })
  });
  if (!response.ok) throw new Error('Could not register the publication alarm.');
};
