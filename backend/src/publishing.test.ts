import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from './index';
import { publishDraft, replaceQuiz, canPublish } from './publishing';
import type { Database } from './db';

test('publication validates trimmed content at the boundary', () => {
  assert.equal(canPublish({ title: '  ab  ', content: 'x'.repeat(20) }), false);
  assert.equal(canPublish({ title: 'abc', content: ' ' + 'x'.repeat(19) }), false);
  assert.equal(canPublish({ title: 'abc', content: 'x'.repeat(20) }), true);
});
test('scheduled work pauses incomplete drafts and alerts the writer', async () => {
  const notifications: unknown[] = [];
  const tx = {
    post: {
      updateMany: async () => ({ count: 1 }),
      findFirst: async () => ({ title: 'Title', content: '' })
    },
    notification: { create: async (input: unknown) => notifications.push(input) }
  };
  const db = {
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx)
  } as unknown as Database;
  assert.equal(await publishDraft(db, 'draft', 'author', true), null);
  assert.equal(notifications.length, 1);
  assert.match(JSON.stringify(notifications), /schedule_failed/);
});
test('a cancelled schedule cannot be claimed by delayed work', async () => {
  const tx = {
    post: {
      updateMany: async ({ where }: { where: { scheduledAt: { lte: Date }; published: boolean } }) => {
        assert.equal(where.published, false);
        assert.ok(where.scheduledAt.lte instanceof Date);
        return { count: 0 };
      }
    }
  };
  const db = {
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx)
  } as unknown as Database;
  assert.equal(await publishDraft(db, 'draft', 'author', true), null);
});
test('unchanged quiz items retain IDs and removed items with attempts are archived', async () => {
  const q = { question: 'What is next?', options: ['one', 'two'], correctIndex: 0, explanation: null };
  const calls: unknown[] = [];
  const tx = {
    quizQuestion: {
      findMany: async () => [
        { ...q, id: 'keep', position: 0 },
        { ...q, id: 'old', position: 1, question: 'Retired question' }
      ],
      updateMany: async (input: unknown) => calls.push(input),
      deleteMany: async (input: unknown) => calls.push(input)
    }
  } as unknown as Database;
  await replaceQuiz(tx, 'post', [q]);
  assert.deepEqual(calls, [
    { where: { id: { in: ['old'] } }, data: { archived: true } },
    { where: { id: { in: ['old'] }, attempts: { none: {} } } }
  ]);
});
const env = { DATABASE_URL: 'postgresql://unused:unused@unused.neon.tech/unused', JWT_SECRET: 'test' };
test('private views and session controls reject anonymous requests', async () => {
  for (const [path, method, status] of [
    ['learning/library', 'GET', 401],
    ['learning/analytics', 'GET', 401],
    ['community/moderation/reports', 'GET', 403],
    ['community/moderation/reports/example', 'POST', 403],
    ['user/revoke', 'POST', 401],
    ['blog/drafts/example', 'DELETE', 401]
  ] as const) {
    const response = await app.request('/api/v1/' + path, { method }, env);
    assert.equal(response.status, status, path);
  }
});
test('recovery is unavailable without delivery configuration', async () => {
  const response = await app.request('/api/v1/user/forgot', { method: 'POST', body: '{}' }, env);
  assert.equal(response.status, 503);
});
