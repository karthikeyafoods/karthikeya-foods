# Production handover

Release 1.0, built against *Karthikeya Foods Developer Sign-off* (5 Dec 2026).
This page lists every handover deliverable, the evidence for each acceptance
milestone, and what the owner still has to supply or decide. Items marked
`[OWNER]` are for the owner to fill in. Nothing here is invented on their behalf.

## Deliverables

| Deliverable (sign-off) | Where | State |
|---|---|---|
| Owner-controlled repository | Private GitHub repository `karthikeyafoods/karthikeya-foods`, default branch `master` | Done. Owned by the business's GitHub account |
| Owner-controlled accounts | Hosting, database, Razorpay, domain and DNS, email/SMS provider, uptime monitor | `[OWNER]`: create each in the business's name, then add the developer as a member (see owner inputs) |
| Design files | Logo and emblem: `public/brand/karthikeya-foods.svg`, `public/brand/emblem.svg`. Colours and type: `src/app/globals.css` | Done for the web. Pack artwork source files: `[OWNER]` |
| Migrations | `drizzle/` (applied with `npm run db:migrate`) | Done. Additive only, enforced by a test |
| Seed data | `src/lib/catalogue-seed.ts` (12 draft 100 g podis, trial pickles unpublished), loaded with `npm run db:seed` | Done |
| API specification | [api.md](api.md), [openapi.json](openapi.json), and `/api/openapi.json` for signed-in staff | Done. A test keeps it in step with the code |
| Report definitions | [reports.md](reports.md) | Done |
| Import template | [sales-import-template.csv](sales-import-template.csv), also **Staff → Imports** | Done |
| Deployment instructions | [environments.md](environments.md) (Railway, cron-job.org, domains), [deployment.md](deployment.md), `Dockerfile` | Done. The container is built and started on an empty database in CI |
| Backup/restore runbook | [runbooks/backup-restore.md](runbooks/backup-restore.md), commands `db:backup`, `db:restore`, `db:drill` | Done. The drill runs in CI on PostgreSQL 17 |
| Rollback runbook | [runbooks/rollback.md](runbooks/rollback.md) | Done |
| Daily operations | [runbooks/daily-checks.md](runbooks/daily-checks.md), `/api/health` | Done |
| Training | [staff-guide.md](staff-guide.md). A walk-through session with each role is still `[OWNER]` to schedule | Guide done |
| Support contact | Developer: `[DEVELOPER NAME, EMAIL, PHONE]`. Hours and response times: `[OWNER + DEVELOPER TO AGREE]` | `[OWNER]` |

### Business-suite additions (branch `feature/production-ready-business-suite`, not yet merged)

| Deliverable | Where | State |
|---|---|---|
| Admin, till, roles, inventory/production guides | [ADMIN_USER_GUIDE.md](../ADMIN_USER_GUIDE.md), [POS_USER_GUIDE.md](../POS_USER_GUIDE.md), [ROLES_AND_PERMISSIONS.md](../ROLES_AND_PERMISSIONS.md), [INVENTORY_AND_PRODUCTION_GUIDE.md](../INVENTORY_AND_PRODUCTION_GUIDE.md) | Written |
| Migrations 0005–0010 | [DATABASE_MIGRATION_GUIDE.md](../DATABASE_MIGRATION_GUIDE.md) | Additive; drill passed on the embedded database; PostgreSQL run in CI after push |
| AWS deployment | [AWS_DEPLOYMENT_GUIDE.md](../AWS_DEPLOYMENT_GUIDE.md), `.github/workflows/deploy-aws.yml` | Prepared, not deployed; `[OWNER]` chooses the hosting option |
| Test evidence | [TEST_REPORT.md](../TEST_REPORT.md) | 203 tests pass; browser checks at three widths |
| Owner inputs and go-live list | [OWNER_INPUTS_REQUIRED.md](../OWNER_INPUTS_REQUIRED.md), [PRODUCTION_READINESS_CHECKLIST.md](../PRODUCTION_READINESS_CHECKLIST.md) | `[OWNER]` |
| Audit log screen | Staff → Audit log | Built |

## Acceptance evidence

`npm test` runs the automated evidence (in-memory PostgreSQL). CI runs it on
every commit, along with migrations on a real PostgreSQL 17 server, a restore
drill and the build.

| Milestone | Automated evidence | Trial on screen (development build) | Still to do on staging |
|---|---|---|---|
| Design review | Display and copy rules in `tests/site.test.ts` (MRP beside price, owner copy stays unapproved, placeholders) | Each phase's screens checked in the browser on desktop and at phone width (375 px) | Owner reviews on their own phone and desktop; official logo and pack artwork; keyboard pass |
| Catalogue trial | `tests/catalogue.test.ts`, `tests/catalogue-store.test.ts`: 12 draft podis, ₹139 MRP for Palli Karam, trade rates hidden from public APIs and exports, trial pickles unpublished, publish and roll back a price | Catalogue screen | Publish a test price and check it on a second device, then roll back |
| Commerce trial | `tests/store.test.ts`: guest order, tracking ownership, pending payment retry, two checkouts racing for the last pack (exactly one wins). `tests/operations.test.ts`: a held lot is never picked | Guest checkout with the test gateway | The same with Razorpay test keys and real webhooks |
| Operations trial | `tests/finance.test.ts`, `tests/operations.test.ts`: worked finance example (day 1 and both days), duplicate offline import refused, credit invoice then collection, payout matched to the bank deposit, SKU export, finance, fulfilment and marketing access | Reports and Finance screens: the worked example's figures match the sign-off table | Run it again on staging with test keys |
| Production handover | `tests/ops.test.ts` (backup and restore of every table, health checks, additive migrations), `tests/api-spec.test.ts` (spec matches the routes and their permissions) | Restore drill on the finance trial database: 30 tables, 112 rows, all matched | **Staging restore and rollback demonstration** (runbooks above), attended by the owner |

## Owner inputs before launch

From the sign-off. Each needs a responsible person and a due date.

| Input | Needed for | Responsible | Due | State |
|---|---|---|---|---|
| Final product and price sheet | Publishing the catalogue | `[OWNER]` | `[DATE]` | Draft catalogue loaded; prices are drafts |
| Retailer (trade) rates | Wholesale imports, private price list | `[OWNER]` | `[DATE]` | Open |
| Pack photos and label copy | Product pages | `[OWNER]` | `[DATE]` | Open |
| Pickle assortment | Which pickles to publish | `[OWNER]` | `[DATE]` | Trial pickles kept unpublished |
| Released opening lots | Selling online | `[OWNER]` | `[DATE]` | Open |
| Cost sheets (unit cost per pack) | Margin and contribution | `[OWNER]` | `[DATE]` | Open: reports show "costs incomplete" until entered |
| Serviceable PINs and delivery fees | Checkout | `[OWNER]` | `[DATE]` | Open |
| Tax setup (GST rate and HSN per pack) | Pricing and invoices | `[OWNER]` | `[DATE]` | Open |
| Returns policy text | Help page, returns handling | `[OWNER]` | `[DATE]` | Draft copy awaiting approval |
| Payment gateway (Razorpay account, test and live keys) | Online payment | `[OWNER]` | `[DATE]` | Test mode chosen; keys open |
| Email: Resend account and verified domain | Customer sign-in and tracking codes, order emails | `[OWNER]` | `[DATE]` | **Code done.** Resend (free plan) is connected; it needs the account, domain verification and API keys (see deployment.md) |
| SMS provider (optional) | Tracking codes by mobile number | `[OWNER]` | `[DATE]` | Not needed at launch; needs DLT registration (e.g. MSG91) |
| Support contact (shown to customers) | Help page, emails | `[OWNER]` | `[DATE]` | Open |
| Staff access (names, emails, roles) | Staff app | `[OWNER]` | `[DATE]` | Owner account first, then **Team** |
| Hosting, database and domain accounts | Staging and production | `[OWNER]` | `[DATE]` | Open. Railway chosen as the default host (5 Dec 2026); setup steps in environments.md |

## Operating targets

| Target | Proposed (handoff) | Agreed at scope approval |
|---|---|---|
| Paid order visible after capture | Within 1 minute | `[OWNER]` |
| Reporting after ingestion | Within 15 minutes (reports read live records, so it is immediate) | `[OWNER]` |
| Reconciliation | Daily | `[OWNER]` |
| Backups | Daily host backups with point-in-time recovery, 14 days kept; our own backup before every release | `[OWNER]` |

How each is met and watched: [reports.md](reports.md#operating-targets) and `/api/health`.

## Exceptions and decisions to record

| Item | Detail | Decision |
|---|---|---|
| Email/SMS delivery | Email: Resend, free plan, chosen 5 Dec 2026. SMS: none yet; a tracking code asked for by mobile number is recorded but not sent | `[OWNER]`: confirm Resend; decide on SMS later |
| Object storage | Not used yet: brand files ship with the site. Needed when pack photos are uploaded from the staff app | `[OWNER]`: defer or add |
| Background worker | A scheduler calling `/api/cron/tick` every minute does this work | Record as agreed |
| Conversion rate | Needs site-visit data, which is not collected yet; the growth report says so | `[OWNER]`: choose analytics, or defer |
| Audit log screen | Sensitive actions and exports are recorded in `audit_events`; there is no screen to browse them yet | `[OWNER]`: defer or add |

Record agreed changes with the affected screen, data contract, cost or schedule
impact, decision date and approving owner, as the sign-off asks.
