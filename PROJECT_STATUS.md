# Karthikeya Foods: project status

Last reviewed: 18 Dec 2026, at `master` commit `7a839b8` plus the uncommitted business-suite work on branch
`feature/production-ready-business-suite` (see DEVELOPMENT_PROGRESS.md; not yet committed, pushed or merged).

This is the shared briefing for any AI assistant (Claude, ChatGPT) or developer
working on this repository. Read it before you change anything. It contains no
passwords, API keys or other credentials, and none should ever be added to it.

## 1. What the project is

An online shop and back office for Karthikeya Foods, which sells Andhra podis
(spice powders) and pickles. It has three parts:

- **Customer website:** browse, basket, checkout, pay, track orders, and a customer account.
- **Staff app** (`/staff`): catalogue, prices, stock lots, orders and packing, offers, delivery areas, imports, finance, reports and team.
- **Operations:** health checks, scheduled jobs, backups and restore, and generated API docs.

The scope comes from the owner's *Karthikeya Foods Developer Sign-off* document
(5 Dec 2026). That document is not in the repository.
[docs/handover.md](docs/handover.md) maps every sign-off deliverable to where it lives.

## 2. Technology stack

| Layer | Choice |
|---|---|
| Language | TypeScript 5 |
| Runtime | Node.js 24 or later (`engines` in package.json) |
| Framework | Next.js 16.5 (App Router, Turbopack, Cache Components on), React 19.3 |
| Styling | Tailwind CSS v4. Brand colours and type are in `src/app/globals.css` |
| Database | PostgreSQL 17 in staging and production. PGlite (embedded PostgreSQL) in development and tests |
| ORM and migrations | Drizzle ORM 0.45 and drizzle-kit. SQL migrations are in `drizzle/` |
| Tests | Vitest 5 (123 tests in 13 files) |
| Lint | ESLint 10 with `eslint-config-next` |
| Payments | Razorpay. Development uses a built-in test gateway |
| Email | Resend over its HTTP API. SMS is recorded but not sent (no provider yet) |
| Container | `Dockerfile`, based on node:24-slim. It migrates the database on start, then runs `next start` |
| CI | GitHub Actions (`.github/workflows/ci.yml`) |
| Chosen host | Railway, with cron-job.org as the every-minute scheduler. Not set up yet. AWS is being considered (section 8) |

Runtime dependencies are only `next`, `react`, `react-dom`, `drizzle-orm`, `pg`
and `@electric-sql/pglite`. Authentication, TOTP, encryption and email are
written in-house with Node's `crypto` and `fetch`; there are no auth or email SDKs.

**Important for assistants:** this Next.js version has breaking changes from
older versions. Read [AGENTS.md](AGENTS.md) and the guides in
`node_modules/next/dist/docs/` before writing Next.js code.

## 3. Repository layout

```
src/app/(site)/        Customer pages: home, shop, product, basket, checkout, orders, track, account, help pages
src/app/staff/         Staff app: sign-in, password, and (app)/ screens
src/app/api/           About 70 route handlers: public, account, orders, admin/*, staff/*, cron, hooks, health
src/components/        Customer components; staff/ and store/ subfolders
src/lib/auth/          Staff authentication (passwords, TOTP, sessions), crypto, cookies
src/lib/db/            Drizzle schema (30 tables) and the database connection (PGlite or pg)
src/lib/store/         Business logic: orders, payments, inventory, fulfilment, refunds, finance, reports, jobs, email, imports
src/lib/env.ts         Every setting, validated at start-up (see section 6)
src/lib/roles.ts       Staff roles and the permission for each action
src/lib/api-spec.ts    API specification; generates docs/openapi.json and docs/api.md
drizzle/               Migrations 0000_init … 0004_finance
scripts/               migrate, seed, create-staff, backup, restore, drill, db-status, api-docs, migrate-deployed.mjs
tests/                 Vitest suites (in-memory PGlite)
docs/                  Handover, deployment, environments, API, reports, staff guide, runbooks
```

## 4. Completed features

All six phases of the sign-off are built and merged into `master`.

| Phase | What works |
|---|---|
| 0–1: Site and catalogue | Brand, home, shop by category, product pages with MRP beside the price, serving ideas, about/help/delivery/returns/privacy/contact pages. Catalogue with draft and publish, revisions and rollback, preview. 12 draft 100 g podis seeded, and trial pickles kept unpublished |
| 2: Pricing | Price revisions with publish and rollback, private trade (retailer) rates hidden from public APIs, CSV price export. Prices are integer paise and include GST |
| 3: Store | Basket, delivery check by PIN code, checkout quote, coupons, guest checkout, Razorpay payment (plus a test gateway in development), payment webhooks with signature checks, payment-status check, stock holds released when they expire (`HOLD_MINUTES`, default 15), and a race-safe last-pack sale. Order tracking with a one-time code; customer account with code sign-in, addresses, favourites and buy-again |
| 4: Staff app | Staff sign-in with password and authenticator (TOTP), temporary passwords, lockout after repeated failures, and four roles (owner, finance, fulfilment, marketing). Orders: review, pack (lot-picked), dispatch, delivered, cancel, returns, refunds. Inventory lots, stock movements and holds. Offers (coupons), delivery PINs, team management. Audit log of sensitive actions |
| 5: Finance and reports | Append-only finance ledger (corrections are reversals), gateway payouts matched to bank deposits, discrepancies, costs and spend, credit invoices and collections, offline sales import with a template, and reports (sales, margin, SKU, growth) |
| 6: Handover | `/api/health` (public summary; full detail with the scheduler secret), backup, restore and restore drill, OpenAPI docs, runbooks, staff guide, handover checklist |
| After the phases | Customer email through Resend, with retries that never send the same email twice. A Dockerfile for staging and production. Staff sign-in fixes: the authenticator key no longer changes on reopen, and `STAFF_MFA=off` works in development only |

**On branch `feature/production-ready-business-suite` (not merged):**

| Area | What works |
|---|---|
| Order safety | Job leases so interrupted jobs recover, one notification per job, payment/refund idempotency, stuck-job health checks |
| Roles and stores | 10 roles with editable permissions, store scope, locations and counters, a grouped admin menu |
| Catalogue | Database categories (English/Telugu), extended product and pack fields, bulk actions, CSV, margin vs markup calculator, the 10-podi launch plan (planning only) |
| Stores and till | Stock per store, transfers with approval and receiving, `/pos` till with barcode, split/credit payments, hold/resume, returns, shifts, cash drawer, day settlement, 58/80 mm and A4 receipts |
| Production | Materials with QC release, confidential recipes with second-person approval, FEFO batches with yield, loss and cost-complete flags, second-person release |
| Purchasing and trade | Suppliers, POs, GRNs, supplier invoices, payments, returns, statements; retailers and distributors with credit limits, private trade prices, trade invoices and statements |
| Finance | Expenses by category and store, profit-and-loss report, supplier payments in cash reports |
| Website and oversight | Admin-managed announcement and banners, audit log screen, customers, notifications, settings/health/backup screen |
| AWS readiness | Database certificate verification, manual-only deploy workflow with rollback, AWS_DEPLOYMENT_GUIDE.md (no resources created) |

Guides: ADMIN_USER_GUIDE.md, POS_USER_GUIDE.md, ROLES_AND_PERMISSIONS.md, INVENTORY_AND_PRODUCTION_GUIDE.md,
DATABASE_MIGRATION_GUIDE.md, TEST_REPORT.md, OWNER_INPUTS_REQUIRED.md, PRODUCTION_READINESS_CHECKLIST.md, CHANGELOG.md.

The evidence for each acceptance milestone (tests and on-screen trials) is in
[docs/handover.md](docs/handover.md#acceptance-evidence).

## 5. Pending work

### Owner inputs (blocking launch)

The full list, with a column for who is responsible and when it is due, is in
[docs/handover.md](docs/handover.md#owner-inputs-before-launch). In short:

- Final products, prices and trade rates
- Pack photos and label copy
- Which pickles to sell
- Opening stock lots
- Cost sheets
- Serviceable PIN codes and delivery fees
- GST rate and HSN code per pack
- Returns policy text
- Support contact details
- Staff list
- Accounts: Razorpay, Resend with a verified domain, hosting and a domain

Owner-facing copy is marked as a draft until it is approved. Use `[OWNER]`
placeholders and never invent business facts.

### Environment setup (not started)

- Hosting accounts, the staging and production environments, and the domain and DNS. The Railway steps are in [docs/environments.md](docs/environments.md).
- An every-minute scheduler that calls `POST /api/cron/tick`.
- An uptime monitor on `/api/health`.
- A `production` branch (the releases branch). It does not exist yet.
- A demonstration of restore and rollback on staging, with the owner present (sign-off milestone).

### Development backlog (decided or deferred by the owner)

| Item | State |
|---|---|
| SMS provider (for example MSG91, which needs DLT registration) | Deferred; codes asked for by mobile are recorded but not sent |
| Object storage for pack photos uploaded from the staff app | Not built; brand files ship with the site |
| A screen to browse the audit log | Built on the business-suite branch (Staff → Audit log) |
| Analytics for conversion rate | Not built; the growth report says the data is missing |
| Database SSL settings for managed PostgreSQL (AWS RDS in particular) | Built on the business-suite branch (`DATABASE_CA_FILE`); not yet tried against a real RDS instance |

### Housekeeping

- The merged branch `environments` still exists locally and on GitHub, and can be deleted.

## 6. Database configuration

- **Engine:** PostgreSQL 17. Migrations only add things, and a test enforces this, so an older release can still run on a newer database after a rollback.
- **Development:** set no `DATABASE_URL`. The app uses PGlite in `./.data/dev` (gitignored), migrates it and loads the draft catalogue on first use.
- **Tests:** an in-memory PGlite database for each test file.
- **Staging and production:** `DATABASE_URL=postgres://…`. The app refuses PGlite there.
  - The container applies pending migrations when it starts (`scripts/migrate-deployed.mjs`). An advisory lock makes two deploys at once wait for each other.
  - Seeding is a separate, deliberate step (`npm run db:seed`).
- **Connection:** `pg` Pool with at most 10 connections (`src/lib/db/index.ts`). There are no explicit SSL options; anything SSL-related comes from the connection string.
- **Schema:** 30 tables in `src/lib/db/schema.ts`:
  - Staff and audit: staff_users, staff_sessions, audit_events
  - Catalogue and pricing: products, product_revisions, variants, price_revisions, publications, cost_versions
  - Stock: lots, stock_movements, reservations
  - Customers: customers, addresses, favourites, customer_codes, customer_sessions
  - Orders: orders, order_lines, order_line_lots, order_returns, shipments, coupons, serviceable_pins
  - Payments and finance: payment_events, refunds, finance_events, finance_discrepancies
  - Background work: jobs, notifications
- **Money:** integer paise everywhere; prices include GST.
- **Backups:**
  - `npm run db:backup` and `db:restore` use pg_dump/pg_restore with PostgreSQL 17 client tools.
  - A restore only goes into an empty database, and is checked against a per-table fingerprint.
  - `npm run db:drill` proves a restore end to end. CI runs it on every commit.
  - Runbook: [docs/runbooks/backup-restore.md](docs/runbooks/backup-restore.md).
- **Useful commands:** `npm run db:status`, `db:migrate`, `db:generate` (after a schema change), `db:seed`.

### Settings

Names only; values live in each host's settings screen, never in the repository.
[`.env.example`](.env.example) documents each one.

| Setting | Purpose |
|---|---|
| `APP_ENV` | Which environment: `development`, `staging` or `production` |
| `DATABASE_URL` | Database connection |
| `AUTH_SECRET` | Encrypts sessions and secrets |
| `CRON_SECRET` | Secret the scheduler sends |
| `SITE_URL` | Public address of the site |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Payments |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | Email |
| `HOLD_MINUTES` | How long stock is held during checkout |
| `APP_RELEASE` | Release identifier shown in health |
| `STAFF_MFA` | `off` skips the authenticator; development only |

The app refuses to start when a staging or production setting is missing or
looks wrong. For example, staging must use Razorpay test keys and production
must use live keys.

## 7. GitHub repository status

- **Repository:** `karthikeyafoods/karthikeya-foods` (private), default branch `master`. It belongs to the business's GitHub account.
- **History:** 20 commits. Pull requests #1–#9 are merged; there are none open.
- **Latest merges:**
  - #9: staff sign-in fixes (`1eb18d9`)
  - #8: staging and production preparation (`af87e60`)
  - #7: Resend email
  - #6: handover
  - #5: finance
- **CI:** passed on #8 and #9 (5 Dec 2026). On every push and pull request it runs, against a PostgreSQL 17 service:
  - typecheck, lint and tests
  - migrations on a real PostgreSQL server
  - the restore drill (its report is uploaded as an artifact)
  - a check that migrations are in step with the schema
  - the production build
  - a container build, started on an empty database, that must report healthy
- **Branches:**
  - `master`: everything.
  - `environments`: merged; can be deleted.
  - `production`: release branch, not created yet.
- **Tags and releases:** none yet. The handover calls this release 1.0.
- **Ways of working so far:**
  - One branch and one pull request per piece of work.
  - CI must pass before a merge.
  - Commit messages describe the change in plain words.

## 8. AWS deployment readiness

**Summary:** prepared on the business-suite branch, not deployed. Full guide, GoDaddy DNS steps and a cost
comparison from official prices are in [AWS_DEPLOYMENT_GUIDE.md](AWS_DEPLOYMENT_GUIDE.md). No AWS resource
has been created and nothing has been bought.

- **Done in code:** certificate-verified database TLS (`DATABASE_CA_FILE`, also for migrations and pg_dump), an optional
  RDS CA bundle and media URL as Docker build arguments, `.github/workflows/deploy-aws.yml` (manual dispatch only, GitHub
  OIDC, environment approval, moving environment tag, health check, rollback by image tag), release id via `APP_RELEASE`.
- **Recommended for launch:** Lightsail instance + Lightsail PostgreSQL (about $27 a month at list prices, plus photo storage).
  App Runner + RDS is the growth path; its RDS and NAT prices could not be confirmed and must be checked in the AWS calculator.
- **Still open:** no infrastructure-as-code (resources are created by hand following the guide); the deploy workflow targets
  App Runner and has not been run; Lightsail deploys are manual (SSH). Railway remains documented and working.

**Decision needed from the owner:** hosting option and AWS account (OWNER_INPUTS_REQUIRED.md).

## 9. Running it locally

```bash
npm install
npm run staff:create -- --email <owner email> --name "<name>" --role owner   # prints a temporary password once
npm run dev                                                                   # http://localhost:3000 and /staff
```

- **On Windows PowerShell:** if `npm` is blocked by the execution policy, use `npm.cmd`.
- **Optional `.env.local`:** gitignored. For example, `STAFF_MFA=off` skips the authenticator locally.
- **Empty shop:** products stay as drafts until they are published in **Staff → Catalogue**.
- **Checks before any pull request:**

  ```bash
  npm run typecheck && npm run lint && npm test && npm run build
  ```

  If `src/lib/api-spec.ts` changed, also run `npm run docs:api`.

## 10. Rules for AI assistants working on this project

1. **Secrets:** never commit or paste secrets, API keys, passwords or real customer data. Test data must be clearly labelled TEST (for example `TEST-SHOP-0001`, `example.test` addresses).
2. **Business facts:** never invent owner facts such as prices, policies or contact details. Use `[OWNER]` placeholders.
3. **Workflow:** work on a branch, keep `master` green, and open a pull request. Commit or push only when the owner asks.
4. **Data model:**
   - Money is integer paise, GST-inclusive.
   - The finance ledger is append-only; corrections are reversals.
   - Migrations stay additive; mark a destructive step `-- destructive: reviewed` only after review.
5. **Permissions:** every staff API route checks a permission from `src/lib/roles.ts`, and `tests/api-spec.test.ts` checks the routes, permissions and docs agree. Update `src/lib/api-spec.ts` with any API change.
6. **Next.js:** read [AGENTS.md](AGENTS.md) first; this Next.js version differs from older ones.
7. **Handover:** keep [docs/handover.md](docs/handover.md) and this file up to date when the status changes.
