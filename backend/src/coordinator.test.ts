import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DatabaseCoordinator } from './coordinator';
import type { Bindings } from './env';
import type { Database } from './db';

const fixture = (databaseFactory?: () => Database, initialized = true) => {
  const values = new Map<string, unknown>(initialized ? [['initialized', true]] : []);
  let alarm: number | null = null;
  const storage = {
    async get(key: string | string[]) {
      return Array.isArray(key) ? new Map(key.map((item) => [item, values.get(item)])) : values.get(key);
    },
    async put(key: string, value: unknown) {
      values.set(key, value);
    },
    async delete(key: string) {
      return values.delete(key);
    },
    async list({ prefix, limit }: { prefix: string; limit: number }) {
      return new Map([...values].filter(([key]) => key.startsWith(prefix)).slice(0, limit));
    },
    async getAlarm() {
      return alarm;
    },
    async setAlarm(value: number) {
      alarm = value;
    },
    async transaction<T>(callback: (value: unknown) => Promise<T>) {
      return callback(storage);
    }
  };
  const state = { storage } as unknown as DurableObjectState;
  const coordinator = new DatabaseCoordinator(state, { DATABASE_URL: 'unused' } as Bindings, databaseFactory);
  return {
    values,
    alarm: () => alarm,
    request: (path: string, method = 'GET', body?: unknown) =>
      coordinator.fetch(
        new Request(`https://coordinator${path}`, {
          method,
          ...(body ? { body: JSON.stringify(body) } : {})
        })
      ),
    fireAlarm: () => coordinator.alarm()
  };
};

const entry = (generation: string, expiresAt = Date.now() + 900000) => ({
  generation,
  expiresAt,
  body: '{"blogs":[]}',
  contentType: 'application/json'
});

describe('persistent public cache', () => {
  it('shares successful reads and rejects expired entries', async () => {
    const f = fixture();
    const miss = await f.request('/cache?key=feed');
    assert.equal(miss.status, 204);
    const generation = miss.headers.get('X-Cache-Generation')!;
    await f.request('/cache', 'PUT', { key: 'feed', entry: entry(generation) });
    assert.equal(await (await f.request('/cache?key=feed')).text(), '{"blogs":[]}');
    await f.request('/cache', 'PUT', { key: 'feed', entry: entry(generation, Date.now() - 1) });
    assert.equal((await f.request('/cache?key=feed')).status, 204);
  });

  it('invalidates cached data and rejects stale fills racing a mutation', async () => {
    const f = fixture();
    const generation = (await f.request('/cache?key=story')).headers.get('X-Cache-Generation')!;
    await f.request('/cache', 'PUT', { key: 'story', entry: entry(generation) });
    await f.request('/invalidate', 'POST');
    assert.equal((await f.request('/cache?key=story')).status, 204);
    await f.request('/cache', 'PUT', { key: 'story', entry: entry(generation) });
    assert.equal((await f.request('/cache?key=story')).status, 204);
  });

  it('bounds entry size and total storage', async () => {
    const f = fixture();
    assert.equal(
      (
        await f.request('/cache', 'PUT', {
          key: 'large',
          entry: { ...entry('0'), body: 'a'.repeat(128 * 1024 + 1) }
        })
      ).status,
      413
    );
    for (let i = 0; i < 205; i++) await f.request('/cache', 'PUT', { key: `feed-${i}`, entry: entry('0') });
    assert.equal([...f.values.keys()].filter((key) => key.startsWith('cache:')).length, 200);
  });
});

describe('publication alarms', () => {
  it('bootstraps existing schedules once without polling on subsequent requests', async () => {
    const f = fixture(undefined, false);
    await f.request('/cache?key=feed');
    const bootstrap = f.alarm();
    assert.ok(bootstrap! > Date.now());
    await f.request('/cache?key=feed');
    assert.equal(f.alarm(), bootstrap);
  });
  it('registers the earliest due time without touching Postgres', async () => {
    const f = fixture(() => {
      throw new Error('Must not open a database');
    });
    const due = Date.now() + 60000;
    await f.request('/schedule', 'POST', { dueAt: due });
    await f.request('/schedule', 'POST', { dueAt: due + 60000 });
    assert.equal(f.alarm(), due);
    await f.request('/schedule', 'POST', { dueAt: due - 10000 });
    assert.equal(f.alarm(), due - 10000);
    assert.equal((await f.request('/schedule', 'POST', { dueAt: 'invalid' })).status, 400);
  });

  it('does not schedule more database checks when no publications are pending', async () => {
    let closed = false;
    const f = fixture(
      () =>
        ({
          post: { findMany: async () => [], findFirst: async () => null },
          $disconnect: async () => {
            closed = true;
          }
        }) as unknown as Database
    );
    await f.fireAlarm();
    assert.equal(f.alarm(), null);
    assert.equal(closed, true);
  });

  it('closes connections and backs off an hour after a database outage', async () => {
    let closed = false;
    const f = fixture(
      () =>
        ({
          post: {
            findMany: async () => {
              throw new Error('Database quota exceeded');
            }
          },
          $disconnect: async () => {
            closed = true;
          }
        }) as unknown as Database
    );
    await f.fireAlarm();
    assert.ok(f.alarm()! >= Date.now() + 3599000);
    assert.equal(closed, true);
  });
});
