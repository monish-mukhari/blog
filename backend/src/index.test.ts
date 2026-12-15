import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { app } from './index';

const env = {
  DATABASE_URL: 'postgresql://unused:unused@unused.neon.tech/unused',
  JWT_SECRET: 'test-secret',
  FRONTEND_URL: 'http://localhost:5173'
};

describe('application routes', () => {
  it('allows the blog, portfolio, and local development origins', async () => {
    const corsEnv = {
      ...env,
      FRONTEND_URL: 'https://blogs-inkwell.vercel.app',
      CORS_ORIGINS: 'https://monishmukhari.vercel.app, https://cv2-gamma.vercel.app'
    };
    for (const origin of [
      corsEnv.FRONTEND_URL,
      'https://monishmukhari.vercel.app',
      'https://cv2-gamma.vercel.app',
      'http://localhost:4173',
      'http://127.0.0.1:4173'
    ]) {
      const response = await app.request('/health', { headers: { Origin: origin } }, corsEnv);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    }
    const preflight = await app.request('/health', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://monishmukhari.vercel.app',
        'Access-Control-Request-Method': 'GET'
      }
    }, corsEnv);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://monishmukhari.vercel.app');
  });

  it('does not grant CORS access to unrelated origins', async () => {
    for (const origin of [
      'https://unrelated.example',
      'https://monishmukhari.vercel.app.evil.example',
      'http://localhost.evil.example:4173',
      'http://127.0.0.1.evil.example:4173'
    ]) {
      const response = await app.request('/health', { headers: { Origin: origin } }, {
        ...env,
        CORS_ORIGINS: 'https://monishmukhari.vercel.app'
      });
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    }
  });

  it('reports service health', async () => {
    const response = await app.request('/health', {}, env);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  it('requires authentication before publishing', async () => {
    const response = await app.request(
      '/api/v1/blog',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'A useful story', content: 'Enough content to pass validation.' })
      },
      env
    );

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Please sign in to continue.' });
  });
});
