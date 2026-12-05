# Runbook: backup and restore

**Who:** the developer or whoever holds the database credentials.
**Goal:** never lose more than a day of records, and prove a backup brings everything back.

## Two layers of backup

1. **The database host's own backups.** Switch on daily automatic backups and
   point-in-time recovery (PITR) for staging and production. Keep at least 14
   days. PITR is the fastest way back from a mistake made at a known time.
2. **Our own backup files.** `npm run db:backup` writes a `pg_dump` file and a
   manifest. The manifest records every table's row count and a checksum of its
   contents. Take one before every release, and at least weekly. Copy both files
   off the server to storage the owner controls. They contain customer contact
   details and private prices, so keep them in private storage.

## Take a backup

With the environment's settings loaded (`APP_ENV`, `DATABASE_URL`, …):

```bash
npm run db:backup
# or choose the file:
npm run db:backup -- --file backups/kf-production-before-release.dump
```

You get `backups/kf-<env>-<time>.dump` and `….dump.json` (the manifest). Keep
the two files together.

## Restore

Restores never write over existing data. Restore into a **new, empty**
database, check it, then switch the app to it.

1. Create an empty database on the same PostgreSQL server (or a new server
   running PostgreSQL 17), for example `karthikeya_restore_20261205`.
2. Restore and verify:

   ```bash
   npm run db:restore -- --file backups/<name>.dump --to postgres://<user>:<password>@<host>:5432/karthikeya_restore_20261205
   ```

   It ends with "Verified: every table matches the backup's manifest". If any
   table differs, it lists the table and exits with an error. Stop and investigate.
3. `DATABASE_URL=<restored database> npm run db:status` shows the migrations are current.
4. Put the site in maintenance if orders could arrive while you switch: pause the scheduler and, in Razorpay, pause webhooks (Razorpay retries them later).
5. Point the environment's `DATABASE_URL` at the restored database and redeploy or restart.
6. Check `/api/health`, sign in to the staff app, open the latest orders and the Reports page.
7. Resume the scheduler and webhooks. Razorpay resends paused webhooks, and the scheduler asks Razorpay before it releases any ended stock hold. For any order still shown as awaiting payment, use **Check payment status**.
8. Keep the old database until the owner agrees it is no longer needed.

**After a point-in-time restore from the host**, run step 3 and steps 5 to 7.
Payments captured after the restore point come back through Razorpay webhooks
and "Check payment status". Look at the Razorpay dashboard for payments in that
window, and enter any bank deposits again.

## Restore drill (prove it works)

Run this on staging after the first deployment, then every quarter. Attach the
report to the release evidence.

```bash
# 1. an empty scratch database
psql "<server URL>/postgres" -c "create database karthikeya_drill"
# 2. back up staging, restore into the scratch database, compare every table
npm run db:drill -- --scratch <server URL>/karthikeya_drill --report drill-staging.md
# 3. drop the scratch database
psql "<server URL>/postgres" -c "drop database karthikeya_drill"
```

The report lists the backup time, the restore time, the number of tables and
rows, and whether each table matches. CI runs the same drill on every commit
against a real PostgreSQL 17 server. The report is kept as the `restore-drill`
artifact.

## Development

The embedded development database (`pglite:./.data/dev`) works the same way.
Stop the dev server first, because only one process can open it:
`npm run db:backup` writes a `.tar.gz`, and
`npm run db:restore -- --file <file> --to pglite:./.data/restored` restores it.
