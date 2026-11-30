import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = await readFile(path.join(root, '.env'), 'utf8');
const value = source.match(/^DATABASE_URL\s*=\s*["']?([^\r\n"']+)/m)?.[1]?.trim();
if (!value) throw new Error('Set the existing Neon PostgreSQL DATABASE_URL in backend/.env first.');
const url = new URL(value);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech')) {
  throw new Error('Expected an existing Neon PostgreSQL connection string in backend/.env.');
}
const labels = url.hostname.split('.');
if (!labels[0].endsWith('-pooler')) labels[0] += '-pooler';
url.hostname = labels.join('.');
url.searchParams.set('sslmode', 'require');
url.searchParams.delete('pgbouncer');
const runtimeUrl = url.toString();
const localFile = path.join(root, '.dev.vars');
let local = '';
try { local = await readFile(localFile, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const assignment = `DATABASE_URL=${JSON.stringify(runtimeUrl)}`;
local = /^DATABASE_URL\s*=/m.test(local)
  ? local.replace(/^DATABASE_URL\s*=.*$/m, () => assignment)
  : `${local.trimEnd()}\n${assignment}\n`;
await writeFile(localFile, local);
await mkdir(path.join(root, '.wrangler'), { recursive: true });
await writeFile(path.join(root, '.wrangler/neon-secrets.json'), JSON.stringify({ DATABASE_URL: runtimeUrl }));
console.log('Prepared the local pooled Neon connection and ignored deployment secrets file. No credentials printed.');
