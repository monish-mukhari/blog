import assert from 'node:assert/strict';
import { it } from 'node:test';
import { hashPassword, verifyPassword } from './auth';

it('preserves PBKDF2 verification and legacy password upgrades with the new runtime', async () => {
  const hash = await hashPassword('correct-password');
  assert.deepEqual(await verifyPassword('correct-password', hash), { valid: true, needsUpgrade: false });
  assert.deepEqual(await verifyPassword('wrong-password', hash), { valid: false, needsUpgrade: false });
  assert.deepEqual(await verifyPassword('legacy', 'legacy'), { valid: true, needsUpgrade: true });
});
