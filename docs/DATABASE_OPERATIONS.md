# Database runtime and compute usage

The Worker connects directly to the existing Neon database through
`@prisma/adapter-neon`. Prisma CLI, client, and adapter are pinned to 7.10.1.
There is no Prisma Accelerate dependency or `prisma://` runtime connection.
The Prisma CLI is a development dependency. Its `@prisma/config` dependency uses
an explicit Effect 3.22.1 override to include the upstream ReDoS fix. Hono and
Wrangler are also pinned to patched releases.
The generated Workerd client and JavaScript engine are bundled with the Worker; generation must not use
`--no-engine`. No database schema migration is needed for this release.

## Connections

Use the existing direct PostgreSQL URL in `backend/.env` for the Prisma CLI.
Use a pooled Neon URL in the Worker's encrypted `DATABASE_URL` secret and local
`.dev.vars`. Do not point development at production for normal development.
Simple queries use the Neon driver's HTTP path. Transactions use a request-scoped
WebSocket pool, limited to three connections, closed in the request's `finally`
block. Background jobs also disconnect in `finally`.

To prepare the existing local connection without printing credentials:

```powershell
cd backend
node scripts/prepare-neon-env.mjs
npm run generate
```

This writes `.dev.vars` and `.wrangler/neon-secrets.json`, both ignored by Git.
It uses the same database as `.env`; it does not create a development database.

## Publishing and digests

Reading endpoints never publish due stories. A SQLite-backed Cloudflare Durable
Object persists an alarm when a story is scheduled. The alarm publishes due
stories and registers the next due time. An empty schedule causes no recurring
publication polling. Cancelling or postponing a story can leave one harmless
alarm that checks the database, then stops or registers the new due time.

The daily `0 0 * * *` UTC cron reconciles pending publications to recover missed
registrations and sends due daily/weekly digests. This is 05:30 IST. Publication
alarms run at the requested time, independently of that cron. Database failures
back off for one hour rather than repeatedly querying during an outage.

The first coordinator request registers a one-time bootstrap alarm to discover
stories scheduled before this release. Later cold starts do not repeat this
database check. The daily reconciliation provides a further recovery path.

## Public cache

The same Durable Object stores public stories, the first five anonymous feed
pages, sitemap, RSS, and share/render documents for 15 minutes. It is shared
across Worker locations. Entries are limited to 128 KiB and the total to 200.
Arbitrary searches and credential-bearing requests bypass it. Private drafts,
bookmarks, reading progress, and personalized feeds are never shared.

Successful public mutations and scheduled publication invalidate the cache by
changing its generation. Reads started before invalidation cannot refill the
new generation with stale data. Browser responses use `no-store` so an independent
browser cache does not defeat invalidation. `X-Cache: HIT`/`MISS` identifies reads.
If invalidation fails during a platform outage, cached content can remain visible
until its 15-minute expiry; the failure is logged.

## Release

```powershell
cd backend
npm run generate
npm run typecheck
npm test
npx wrangler deploy --dry-run --outdir .wrangler-dry-run src/index.ts
```

Deploy the code, Durable Object binding, daily trigger, and replacement connection
secret together. Do not replace the live connection secret before deploying the
new client, since the old client requires Accelerate.

```powershell
npx wrangler deploy --minify --secrets-file .wrangler/neon-secrets.json src/index.ts
```

After deployment, delete the ignored temporary secrets file when it is no longer
needed. Deploy the frontend through the established Vercel workflow as well.

## Verification and monitoring

- Check `/health` (liveness only; deliberately does not query Neon).
- Confirm anonymous `/api/v1/blog/bulk` changes from `MISS` to `HIT` and stays
  readable from cache without another database query.
- Verify publishing, editing, unpublishing, and deletion invalidate public reads.
- Verify signed-in requests bypass shared caching and retain personalized state.
- Test one scheduled publication, cancellation, and rescheduling.
- Compare Neon's daily CU-hours and active/idle periods before and after release.
  Verify the compute size and keep usage alerts enabled where supported.
- Database quota/connection failures return `503 DATABASE_UNAVAILABLE` with
  `Retry-After`; other errors remain `500` and include a request ID.

These changes cannot restore an exhausted Neon allowance. A quota reset or plan
upgrade is still required before database-backed acceptance tests can pass.
The free-tier budget also depends on traffic, compute size, and other clients
using the same Neon project.
