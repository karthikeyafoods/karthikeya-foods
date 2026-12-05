# Deployment

Step-by-step setup on Railway, with the scheduler and domains, is in
[environments.md](environments.md). This page covers what any host needs, and
the release checklist.

There are two hosted environments, **staging** and **production**. Each has its
own database, secrets and payment keys; nothing is shared between them. Deploy
to staging first, run the checks below, and only then deploy the same commit to
production.

## What you need

| Piece | Requirement |
|---|---|
| App host | Chosen: Railway, building the repository's `Dockerfile`. Any host that runs Docker images works the same way. The container migrates the database on start, then serves on `PORT` |
| Database | PostgreSQL 17, one per environment, with daily automatic backups and point-in-time recovery switched on |
| Scheduler | Chosen: cron-job.org (free). Something that calls `POST https://<site>/api/cron/tick` every minute with `Authorization: Bearer <CRON_SECRET>`. This stands in for a background worker: it releases ended stock holds and sends queued customer messages |
| Uptime check | Polls `GET https://<site>/api/health` every minute and alerts on a non-200 reply |
| Payments | A Razorpay account: test keys for staging, live keys for production |
| Email | [Resend](https://resend.com), free plan (about 3,000 emails a month, 100 a day). Verify the site's domain in Resend, using the DNS records it gives you (SPF, DKIM). Then set `RESEND_API_KEY` and `EMAIL_FROM`. Without them, emails (including customer sign-in and tracking codes) are recorded but not sent, and `/api/health` says so |
| SMS | No provider yet. A tracking code asked for by mobile number is recorded but not sent; customers can track by email instead. Adding SMS needs DLT registration (see [handover.md](handover.md)) |
| Backup tools | PostgreSQL 17 client tools (`pg_dump`, `pg_restore`, `psql`) wherever you run `npm run db:backup` |

Product and brand images are files in `public/` and ship with each release, so
no object storage is needed yet. Add it when pack photos are uploaded through
the staff app rather than committed.

## Settings

Set these in the host's settings for each environment. `.env.example` explains each one.

| Variable | Staging | Production |
|---|---|---|
| `APP_ENV` | `staging` | `production` |
| `DATABASE_URL` | staging database | production database |
| `AUTH_SECRET` | 32+ random characters | different 32+ random characters |
| `CRON_SECRET` | 24+ random characters | different value |
| `SITE_URL` | `https://staging.<domain>` | `https://<domain>` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `rzp_test_…` keys | `rzp_live_…` keys |
| `RESEND_API_KEY` | a Resend key for staging | a different Resend key |
| `EMAIL_FROM` | e.g. `Karthikeya Foods <orders@staging.<domain>>` | e.g. `Karthikeya Foods <orders@<domain>>` |
| `EMAIL_REPLY_TO` | optional | optional: the support inbox |
| `HOLD_MINUTES` | optional, default 15 | optional, default 15 |
| `APP_RELEASE` | the commit id being deployed (many hosts set `VERCEL_GIT_COMMIT_SHA` instead) | same |

The app refuses to start when a staging or production setting is missing, when
it is the development value, or when the Razorpay keys are for the wrong
environment.

Make a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## First deployment

1. Create the database and set the settings above.
2. Migrations: the container applies them when it starts. Without the container, run `npm run db:migrate` with that environment's settings.
3. Load the draft catalogue: `npm run db:seed`. It is safe to run again, and nothing is published by it.
4. Create the owner: `npm run staff:create -- --email <owner email> --name "<name>" --role owner`. It prints a temporary password once. The owner signs in at `/staff/sign-in`, sets up an authenticator app and chooses a new password. The owner adds everyone else under **Team**.
5. Deploy the app.
6. In Razorpay, turn on automatic capture and add a webhook to `https://<site>/api/hooks/payments` for `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`, using `RAZORPAY_WEBHOOK_SECRET`.
7. Set up the scheduler and the uptime check.
8. Send yourself a sign-in code from `/account` and check it arrives (and not in spam).
9. Check: `curl https://<site>/api/health` shows `"status":"ok"` and the release you deployed. `curl -H "Authorization: Bearer <CRON_SECRET>" https://<site>/api/health` shows the detailed checks.
10. Run a backup and a restore drill ([runbooks/backup-restore.md](runbooks/backup-restore.md)).

## Every release

1. CI passes on the commit: lint, typecheck, tests, migrations on real PostgreSQL, a restore drill, the container started on an empty database, the migration drift check and the build.
2. Take a backup of the environment: `npm run db:backup`.
3. Note the release that is live now (`/api/health`), so you can roll back to it.
4. Deploy the new release (on Railway: merge to `master` for staging, then promote to `production`, see [environments.md](environments.md#releasing)). The container applies migrations before serving. Migrations only add things (a test enforces this), so the release that is still live keeps working.
5. Check `/api/health` shows the new release and `"status":"ok"`. Then place a test order on staging, or look at the latest orders on production.
6. If anything is wrong, follow [runbooks/rollback.md](runbooks/rollback.md).

Do steps 2 to 5 on staging first, then on production with the same commit.

## Useful commands

| Command | What it does |
|---|---|
| `npm run db:status` | Migrations applied versus this release, and the health checks |
| `npm run db:backup` | Back up `DATABASE_URL` to `backups/`, with a manifest |
| `npm run db:restore -- --file <backup> --to <empty database>` | Restore into an empty database and verify it against the manifest |
| `npm run db:drill -- --scratch <empty database> --report drill.md` | Back up, restore into a scratch database, prove they match, and write a report |
| `npm run docs:api` | Regenerate `docs/openapi.json` and `docs/api.md` after changing `src/lib/api-spec.ts` |
