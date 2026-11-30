import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { publicCacheKey, changesPublicContent } from './public-cache';
import { isDatabaseUnavailable } from './database-errors';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { publicCache } from './public-cache';
import type { Bindings, Variables } from './env';

const request = (path: string, init?: RequestInit) => new Request(`https://backend.example${path}`, init);

describe('public cache eligibility', () => {
  it('excludes credentials, private routes, personalized feeds, and arbitrary searches', () => {
    for (const path of [
      '/api/v1/blog/mine',
      '/api/v1/blog/drafts/123',
      '/api/v1/blog/manage/123',
      '/api/v1/blog/bulk?saved=true',
      '/api/v1/blog/bulk?following=true',
      '/api/v1/blog/bulk?search=hello',
      '/api/v1/blog/bulk?page=6',
      '/api/v1/community/profile/me'
    ]) {
      assert.equal(publicCacheKey(request(path)), null, path);
    }
    assert.equal(
      publicCacheKey(request('/api/v1/blog/bulk', { headers: { Authorization: 'Bearer test' } })),
      null
    );
    assert.equal(publicCacheKey(request('/api/v1/blog/bulk', { headers: { Cookie: 'session=test' } })), null);
  });

  it('normalizes feed parameters while preserving filters and canonical origins', () => {
    assert.equal(
      publicCacheKey(request('/api/v1/blog/bulk')),
      publicCacheKey(request('/api/v1/blog/bulk?limit=12&page=1'))
    );
    assert.notEqual(
      publicCacheKey(request('/api/v1/blog/bulk?topic=Work')),
      publicCacheKey(request('/api/v1/blog/bulk?topic=Life'))
    );
    assert.notEqual(
      publicCacheKey(request('/sitemap.xml'), 'https://one.example'),
      publicCacheKey(request('/sitemap.xml'), 'https://two.example')
    );
    assert.ok(publicCacheKey(request('/api/v1/blog/story-slug')));
  });

  it('invalidates public mutations but leaves autosaves and progress alone', () => {
    assert.equal(changesPublicContent(request('/api/v1/blog/drafts', { method: 'POST' })), false);
    assert.equal(
      changesPublicContent(request('/api/v1/learning/stories/id/progress', { method: 'PUT' })),
      false
    );
    for (const path of [
      '/api/v1/blog',
      '/api/v1/blog/id/publish',
      '/api/v1/blog/id/unpublish',
      '/api/v1/blog/id/revisions/revision/restore',
      '/api/v1/community/profile/me'
    ]) {
      assert.equal(changesPublicContent(request(path, { method: 'POST' })), true, path);
    }
  });
});

describe('database failure classification', () => {
  it('reports quota and connection failures as unavailable without masking application bugs', () => {
    assert.equal(isDatabaseUnavailable(new Error('Your account or project has exceeded the quota.')), true);
    assert.equal(isDatabaseUnavailable(Object.assign(new Error('Unavailable'), { code: 'P1001' })), true);
    assert.equal(isDatabaseUnavailable(new Error('Column missing')), false);
    assert.equal(isDatabaseUnavailable(new TypeError('Undefined property')), false);
  });
});

it('serves cached reads with fresh CORS headers, bypasses private reads, and invalidates after writes', async () => {
  let generation = '0';
  const entries = new Map<string, { body: string; contentType: string; generation: string }>();
  const namespace = {
    idFromName: () => 'one',
    get: () => ({
      async fetch(input: string, init?: RequestInit) {
        const url = new URL(input);
        if (url.pathname === '/invalidate') {
          generation = '1';
          return new Response(null, { status: 204 });
        }
        if (init?.method === 'PUT') {
          const { key, entry } = JSON.parse(String(init.body));
          entries.set(key, entry);
          return new Response(null, { status: 204 });
        }
        const entry = entries.get(url.searchParams.get('key')!);
        return entry?.generation === generation
          ? new Response(entry.body, { headers: { 'Content-Type': entry.contentType } })
          : new Response(null, { status: 204, headers: { 'X-Cache-Generation': generation } });
      }
    })
  } as unknown as DurableObjectNamespace;
  const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();
  app.use('*', cors({ origin: (origin) => origin }));
  app.use('*', publicCache);
  let reads = 0;
  app.get('/api/v1/blog/bulk', (context) => {
    reads++;
    return context.json({ version: reads, private: Boolean(context.req.header('Authorization')) });
  });
  app.post('/api/v1/blog', (context) => context.json({ saved: true }));
  const env = { DATABASE_COORDINATOR: namespace } as Bindings;
  const get = (origin: string, authorization?: string) =>
    app.request(
      '/api/v1/blog/bulk',
      {
        headers: { Origin: origin, ...(authorization ? { Authorization: authorization } : {}) }
      },
      env
    );
  assert.equal((await get('https://one.example')).headers.get('X-Cache'), 'MISS');
  const hit = await get('https://two.example');
  assert.equal(hit.headers.get('X-Cache'), 'HIT');
  assert.equal(hit.headers.get('Access-Control-Allow-Origin'), 'https://two.example');
  assert.equal(hit.headers.get('Cache-Control'), 'no-store');
  assert.equal(reads, 1);
  const privateResponse = await get('https://two.example', 'Bearer reader');
  assert.equal((await privateResponse.json()).private, true);
  assert.equal(reads, 2);
  assert.equal((await (await get('https://one.example')).json()).private, false);
  await app.request('/api/v1/blog', { method: 'POST' }, env);
  assert.equal((await get('https://one.example')).headers.get('X-Cache'), 'MISS');
  assert.equal(reads, 3);
});
