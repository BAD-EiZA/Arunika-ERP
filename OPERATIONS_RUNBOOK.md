# Operations runbook (draft)

Not proof of live deployment. No backup, restore, monitoring, or SMTP delivery verified against production. Assign operator; test on staging before use.

## Inventory

- App: Next.js 16; database: PostgreSQL via Prisma (`src/lib/db.ts`).
- Authentication: Kinde; `MOCK_AUTH=true` must never run in production.
- Uploads: Cloudinary (`src/lib/cloudinary.ts`); database backups **do not** contain Cloudinary assets.
- Notifications: `EmailOutbox` table; no SMTP transport in repo. Queued mail is not delivered.

## Backup PostgreSQL

Use a restricted DB account, direct connection (avoid session poolers). Create encrypted off-host storage; enforce access controls and retention. Example (Unix shell; adapt for your host):

```sh
pg_dump --format=custom --no-owner --no-privileges --file=erp-$(date -u +%F).dump "$DIRECT_URL"
pg_restore --list erp-YYYY-MM-DD.dump > /dev/null
```

Copy the dump off-host immediately. Verify size/checksum; run a restore drill in isolated staging at least monthly. Schedule and alert on missed/failed dumps; set retention and recovery point objective (RPO) with the business owner. A nightly dump implies up to 24h of lost writes; no point-in-time recovery is configured by this repo. Back up secrets separately in a secure vault; never commit `.env` or dumps.

Cloudinary images/files need a separate export policy or provider backup assurance. No such export exists in this repo.

## Restore PostgreSQL

1. Confirm incident scope, acceptable data loss, operator approval. Preserve failed instance for investigation.
2. Provision isolated staging with matching PostgreSQL major version and app build; use a fresh empty database. Do **not** run demo seeds on restored data.
3. Test dump before production cutover:

   ```sh
   pg_restore --dbname "$TARGET_DB_URL" --no-owner --no-privileges --exit-on-error erp-YYYY-MM-DD.dump
   ```

4. Start matching app build with `DATABASE_URL`/`DIRECT_URL` pointed at staging; run `GET /api/health/ready`, authenticate, compare row counts and critical business totals against backup-time baselines. Check Cloudinary references separately.
5. For production restore, freeze writes, use a fresh target DB, repeat step 3, switch connection strings after validation. Resume writes only after smoke tests. Record start/end times and missing data; recovery time objective (RTO) is **unmeasured**.

Do not run `prisma migrate dev`, `db:seed`, or `db:seed-demo` against restored production data. Only apply pending migrations with `npx prisma migrate deploy` after validating the build/dump version, using `DIRECT_URL` (`prisma.config.ts`). A DB restore does not restore Cloudinary assets.

## Monitoring

- Poll `GET /api/health/ready` externally every minute; alert on non-2xx, `ok:false`, or repeated timeout. DB `SELECT 1`, Kinde/Cloudinary env presence, and `MOCK_AUTH` flag are checked. Env presence does **not** prove vendor access. Modules array lists configured route prefixes, not tested functionality.
- Capture `next start` stdout/stderr in the hosting platform and alert on uncaught errors; there is no error-tracking integration in-repo. Avoid logging tokens, credentials, or personal data.
- Alert on stale/failed outbox counts:

  ```sql
  SELECT status, count(*) FROM "EmailOutbox" GROUP BY status;
  SELECT count(*) FROM "EmailOutbox" WHERE status = 'PENDING' AND "createdAt" < now() - interval '15 minutes';
  ```

- Verify scheduled backup completion, off-host copy, and monthly restore drill; report failures to operator. Configure external uptime/log/backup alert destinations before claiming monitoring is active.

## Email incident

`notifyUser()` queues `PENDING` rows; `flushEmailOutbox()` currently marks `DELIVERY_FAILED` when SMTP is missing/unimplemented. There is no cron/worker here. Do not tell users email was sent. Once transport exists, review failure reason, validate sender/recipient, then run an approved flush: both `PENDING` and `DELIVERY_FAILED` rows are selected for retry. Do not retry without rate limits or confirming provider state. SMTP accepted but DB update failed can cause duplicate delivery on retry; no provider idempotency or exactly-once guarantee.

## Gaps

- SMTP transport missing; `nodemailer` approval/install required (lead owns dependencies). Raw Node `net`/`tls` is not an SMTP client. No schema change permitted.
- No backup job, off-host copy, disaster-recovery drill, Cloudinary export, alert routing, log aggregation, or live deployment evidence exists in this repo.
- Outbox lacks attempt counter and atomic claim; concurrent `flushEmailOutbox()` calls can deliver duplicates once transport exists. Add leasing/idempotency before scheduled concurrent flushes.
- Readiness endpoint proves reachability/configuration only, not vendor function or business correctness.
