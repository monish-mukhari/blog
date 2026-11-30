import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createDatabase, createDatabaseAdapter, getDatabase, closeDatabase } from './db';
import { neonConfig } from '@neondatabase/serverless';

it('rejects retired Accelerate URLs instead of silently using the old service', () => {
  assert.throws(() => createDatabase('prisma://unused'), /Neon PostgreSQL/);
});

it('reuses one client inside a request, isolates requests, and closes their clients', async () => {
  const env = { DATABASE_URL: 'postgresql://unused:unused@unused-pooler.neon.tech/unused' };
  const first = { env };
  const second = { env };
  const client = getDatabase(first);
  assert.equal(getDatabase(first), client);
  assert.notEqual(getDatabase(second), client);
  await closeDatabase(first);
  const reopened = getDatabase(first);
  assert.notEqual(reopened, client);
  await Promise.all([closeDatabase(first), closeDatabase(second)]);
});

it('executes through the direct Neon HTTP adapter without Accelerate', async () => {
  const previous = neonConfig.fetchFunction;
  const urls: string[] = [];
  neonConfig.fetchFunction = async (input) => {
    urls.push(String(input));
    return new Response(
      JSON.stringify({
        fields: [{ name: 'value', dataTypeID: 23 }],
        rows: [['1']],
        rowCount: 1,
        command: 'SELECT',
        rowAsArray: true
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  };
  const adapter = await createDatabaseAdapter(
    'postgresql://unused:unused@unused-pooler.neon.tech/unused'
  ).connect();
  try {
    const result = await adapter.queryRaw({ sql: 'SELECT 1 AS value', args: [], argTypes: [] });
    assert.deepEqual(result.rows, [[1]]);
    assert.equal(urls.length, 1);
    assert.ok(new URL(urls[0]).hostname.endsWith('.neon.tech'));
    assert.ok(!urls[0].includes('prisma'));
  } finally {
    await adapter.dispose();
    neonConfig.fetchFunction = previous;
  }
});
