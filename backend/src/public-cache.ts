import type { MiddlewareHandler } from 'hono';
import type { Bindings, Variables } from './env';
import { coordinatorRequest, type CachedContent } from './coordinator';
import { parseStoryListOptions } from './blog-utils';
import { logError } from './observability';

export const publicCacheKey = (request: Request, frontendUrl?: string): string | null => {
  if (request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('Cookie'))
    return null;
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/api/v1/blog/bulk') {
    if (url.searchParams.get('saved') === 'true' || url.searchParams.get('following') === 'true') return null;
    const options = parseStoryListOptions(Object.fromEntries(url.searchParams));
    // Bound cache cardinality; arbitrary searches go straight to the database.
    if (options.search || options.page > 5) return null;
    return JSON.stringify([url.origin, path, options]);
  }
  if (/^\/api\/v1\/blog\/[^/]+$/.test(path)) {
    if (['mine', 'drafts', 'manage'].includes(path.split('/').pop()!)) return null;
    return `${url.origin}${path}`;
  }
  if (['/sitemap.xml', '/rss.xml'].includes(path) || /^\/(render|share)\/[^/]+$/.test(path)) {
    return JSON.stringify([url.origin, frontendUrl, path]);
  }
  return null;
};

export const changesPublicContent = (request: Request) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false;
  const path = new URL(request.url).pathname;
  if (path.startsWith('/api/v1/blog')) {
    return !/\/(drafts|edit|duplicate|bookmark|schedule)(\/|$)/.test(path);
  }
  return (
    path.startsWith('/api/v1/community/profile') ||
    path.startsWith('/api/v1/community/comments') ||
    path.startsWith('/api/v1/community/posts') ||
    path.startsWith('/api/v1/learning/series')
  );
};

export const publicCache: MiddlewareHandler<{ Bindings: Bindings; Variables: Variables }> = async (
  context,
  next
) => {
  const key = publicCacheKey(context.req.raw, context.env.FRONTEND_URL);
  const enabled = Boolean(context.env.DATABASE_COORDINATOR);
  let generation: string | null = null;
  if (key && enabled) {
    try {
      const cached = await coordinatorRequest(context.env, `/cache?key=${encodeURIComponent(key)}`);
      if (cached.status === 200) {
        context.header('X-Cache', 'HIT');
        context.header('Cache-Control', 'no-store');
        return context.newResponse(await cached.text(), 200, {
          'Content-Type': cached.headers.get('Content-Type')!
        });
      }
      generation = cached.headers.get('X-Cache-Generation');
    } catch (error) {
      logError('public_cache_read_failed', error);
    }
  }
  await next();
  // Browser/CDN caches must not outlive our mutation-aware shared cache.
  if (!context.req.path.startsWith('/media/')) context.header('Cache-Control', 'no-store');
  if (!enabled) return;
  if (context.res.ok && changesPublicContent(context.req.raw)) {
    try {
      const result = await coordinatorRequest(context.env, '/invalidate', { method: 'POST' });
      if (!result.ok) throw new Error('Cache invalidation failed.');
    } catch (error) {
      logError('public_cache_invalidation_failed', error);
    }
  }
  if (key && generation !== null && context.res.status === 200) {
    context.header('X-Cache', 'MISS');
    const entry: CachedContent = {
      body: await context.res.clone().text(),
      contentType: context.res.headers.get('Content-Type') || 'application/json',
      expiresAt: Date.now() + 15 * 60 * 1000,
      generation
    };
    try {
      await coordinatorRequest(context.env, '/cache', {
        method: 'PUT',
        body: JSON.stringify({ key, entry })
      });
    } catch (error) {
      logError('public_cache_write_failed', error);
    }
  }
};
