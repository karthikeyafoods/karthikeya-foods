# Environments: development, staging, production

| | Development | Staging | Production |
|---|---|---|---|
| Runs on | Your computer | Railway, environment `staging` | Railway, environment `production` |
| Database | Built-in (PGlite, in `.data/dev`) | Its own PostgreSQL on Railway | Its own PostgreSQL on Railway |
| Deploys from | Your working copy | Branch `master`, automatically | Branch `production`, when you promote |
| Payments | Built-in test gateway | Razorpay **test** keys | Razorpay **live** keys |
| Email | Printed in the terminal | Resend, staging key | Resend, production key |
| Data | Yours to play with | TEST data only | Real customers |

Nothing is shared between staging and production: not the database, secrets,
payment keys or email keys. The app refuses to start if a staging or
production setting is missing or belongs to the other environment.

The container image is built from the `Dockerfile`. On start, it applies any
pending database migrations, then serves the site. Railway uses the Dockerfile
automatically. Another host that runs Docker images would work the same way.

## Development (already working)

```bash
npm install
npm run staff:create -- --email you@example.com --name "Your Name" --role owner
npm run dev
```

Open http://localhost:3000, and http://localhost:3000/staff for the staff app.
Copy `.env.example` to `.env.local` only if you want to change a setting. For
example, to try real email, add a Resend key and `EMAIL_FROM`.

## One-time setup (the owner does this; about an hour)

Accounts must be in the business's name, using the business email. Never share
passwords. Share keys only through the host's own settings screens, or with a
password manager.

### 1. Railway project

1. Sign up at railway.com with the business's GitHub account, `karthikeyafoods`.
   Choose a paid plan: the free trial is not meant for a live shop. Usage for
   this app is expected to be a few US dollars a month; Railway shows it as it goes.
2. **New project → Deploy from GitHub repo →** `karthikeyafoods/karthikeya-foods`.
   This creates the `production` environment with one service, the app.
3. In the project, **+ New → Database → PostgreSQL**.
4. **Environments → New environment →** `staging`, choosing **Duplicate
   production**. Staging gets its own app service and its own PostgreSQL.

### 2. Which branch each environment deploys

- **staging:** app service **Settings → Source → Branch:** `master`. Every merge
  to `master` deploys to staging.
- **production:** app service **Settings → Source → Branch:** `production`.
  Production changes only when you promote (see "Releasing" below).
- In both, app service **Settings → Deploy → Healthcheck path:** `/api/health`.

Create the `production` branch once, from `master` on GitHub (**Branches → New branch**).

### 3. Settings (app service → Variables), per environment

| Variable | Staging | Production |
|---|---|---|
| `APP_ENV` | `staging` | `production` |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway's reference to this environment's database) | same reference |
| `AUTH_SECRET` | new random value | **different** new random value |
| `CRON_SECRET` | new random value | **different** new random value |
| `SITE_URL` | `https://staging.<your domain>` | `https://<your domain>` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `rzp_test_…` set | `rzp_live_…` set (add when ready to take real payments) |
| `RESEND_API_KEY` | staging key | production key |
| `EMAIL_FROM` | `Karthikeya Foods <orders@staging.<your domain>>` | `Karthikeya Foods <orders@<your domain>>` |
| `EMAIL_REPLY_TO` | optional | the support inbox |

To make a random value, run this on your computer and paste the result:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Railway sets `PORT` and the release id (`RAILWAY_GIT_COMMIT_SHA`) itself.

### 4. Domains

App service **Settings → Networking → Custom domain**:
`staging.<your domain>` on staging, and `<your domain>` (plus `www`) on
production. Add the DNS records Railway shows at your domain registrar. Until
then, Railway's own `….up.railway.app` address works for testing: put that in
`SITE_URL`.

### 5. Scheduler (free): cron-job.org

Railway's own cron cannot run more often than every 5 minutes, and the app
needs a call every minute. Create a free account at cron-job.org (business
email), then add two jobs:

| | Staging | Production |
|---|---|---|
| URL | `https://staging.<your domain>/api/cron/tick` | `https://<your domain>/api/cron/tick` |
| Schedule | Every minute | Every minute |
| Method | POST | POST |
| Header | `Authorization: Bearer <staging CRON_SECRET>` | `Authorization: Bearer <production CRON_SECRET>` |
| Notify on failure | on | on |

### 6. Uptime alert (free)

Add a monitor on `https://<your domain>/api/health` (cron-job.org's failure
notice, UptimeRobot or Better Stack all have free plans). Alert the owner's
email and phone.

### 7. Razorpay and Resend

- **Razorpay:** for each environment, add a webhook to `https://<site>/api/hooks/payments`, as in [deployment.md](deployment.md) step 6. Test mode is for staging, live mode for production.
- **Resend:** add and verify the domain, then create one key for staging and one for production ([deployment.md](deployment.md)).

### 8. First owner account (per environment)

Railway app service → **⋮ → Shell** (or `railway run` from your computer, if you use the Railway command line):

```bash
npm run staff:create -- --email <owner email> --name "<name>" --role owner
```

It prints a temporary password once. Sign in at `/staff/sign-in`, set up the
authenticator app and choose a new password. On staging, also run
`npm run db:seed` to load the draft catalogue. On production, run it only when
the owner is ready to start from the draft catalogue.

### 9. Backups

Railway PostgreSQL service → **Backups**: turn on scheduled backups, if your
plan includes them. Either way, take our own backup before each release with
`npm run db:backup` from a computer that has the PostgreSQL 17 client tools
([runbooks/backup-restore.md](runbooks/backup-restore.md)). Use the database's
public URL, from the PostgreSQL service → **Connect**.

### 10. Check each environment

- `https://<site>/api/health` shows `"status":"ok"` and the commit you expect.
- With the scheduler secret, the detailed view shows `"email":"resend"`, current migrations and no overdue jobs.
- Sign in to the staff app; on staging, place a test order with the Razorpay test card.

## Releasing

1. Merge the change to `master` on GitHub. CI must pass, including building
   this container and starting it on an empty database.
2. Railway deploys it to **staging**. The container migrates the staging database first.
3. Check staging: `/api/health`, a test order, and the screens the change touched.
4. **Promote to production:** on GitHub, open a pull request from `master`
   into `production` and merge it. Railway deploys the same commit to production.
   Take a backup first if the release has a migration.
5. Check `https://<your domain>/api/health` shows the new release.

To roll back production, use Railway's deployment list on the app service
(**⋮ → Redeploy** on the previous deployment), as in
[runbooks/rollback.md](runbooks/rollback.md). Migrations only add things, so
the older release runs safely on the newer database.
