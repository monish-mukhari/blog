import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { blogRouter } from './routes/blog';
import { mediaRouter, serveMedia } from './routes/media';
import { seoRouter } from './routes/seo';
import { userRouter } from './routes/user';
import { learningRouter } from './routes/learning';
import { communityRouter } from './routes/community';
import { logError, logEvent, reportError } from './observability';
import { closeDatabase, getDatabase } from './db';
import { coordinatorRequest } from './coordinator';
import { publicCache } from './public-cache';
import type { Bindings } from './env';
import { isDatabaseUnavailable } from './database-errors';
export { DatabaseCoordinator } from './coordinator';

const app = new Hono<{
  Bindings: Bindings;
  Variables: { userId: string | undefined; requestId: string };
}>();
app.use('*', async (context, next) => {
  const requestId = context.req.header('X-Request-ID') || crypto.randomUUID();
  const startedAt = Date.now();
  context.set('requestId', requestId);
  context.header('X-Request-ID', requestId);
  try {
    await next();
  } finally {
    await closeDatabase(context);
  }
  logEvent('request_completed', {
    requestId,
    method: context.req.method,
    path: context.req.path,
    status: context.res.status,
    durationMs: Date.now() - startedAt
  });
});
app.use(
  '/*',
  cors({
    origin: (origin, context) => {
      const { FRONTEND_URL: configuredOrigin, CORS_ORIGINS: corsOrigins } = context.env as Bindings;
      if (!configuredOrigin) return origin;
      const additionalOrigins = (corsOrigins || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      if (origin === configuredOrigin || additionalOrigins.includes(origin)) return origin;
      try {
        const url = new URL(origin);
        if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return origin;
      } catch {
        return null;
      }
      return null;
    },
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  })
);
app.use('*', publicCache);
app.get('/health', (context) => context.json({ status: 'ok' }));
app.get('/media/:id', async (context) => {
  const media = await serveMedia(getDatabase(context), context.req.param('id'));
  if (!media) return context.json({ error: 'Image not found.' }, 404);
  return new Response(media.data, {
    headers: {
      'Content-Type': media.mimeType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff'
    }
  });
});
app.route('/', seoRouter);
app.route('/api/v1/user', userRouter);
app.route('/api/v1/blog', blogRouter);
app.route('/api/v1/media', mediaRouter);
app.route('/api/v1/learning', learningRouter);
app.route('/api/v1/community', communityRouter);
app.notFound((context) => context.json({ error: 'Not found' }, 404));
app.onError((error, context) => {
  logError('unhandled_request_error', error, {
    requestId: context.get('requestId'),
    method: context.req.method,
    path: context.req.path
  });
  reportError(context, error);
  if (isDatabaseUnavailable(error)) {
    context.header('Retry-After', '3600');
    return context.json(
      {
        error: 'The database is temporarily unavailable. Please try again later.',
        code: 'DATABASE_UNAVAILABLE',
        requestId: context.get('requestId')
      },
      503
    );
  }
  return context.json(
    { error: 'Internal server error', code: 'INTERNAL_ERROR', requestId: context.get('requestId') },
    500
  );
});

export { app };

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Bindings, context: ExecutionContext) {
    context.waitUntil(
      coordinatorRequest(env, '/reconcile', { method: 'POST' }).then((response) => {
        if (!response.ok) throw new Error('Daily schedule reconciliation failed.');
      })
    );
  }
};
