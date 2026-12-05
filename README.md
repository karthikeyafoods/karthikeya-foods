# Karthikeya Foods

The website, store and owner dashboard for Karthikeya Foods. It is built to the
Release 1.0 developer sign-off (5 December 2026).

## Status

| Phase | Scope | State |
|---|---|---|
| 0 Foundations | Database schema and migrations, environment separation, staff sign-in with MFA, server-side roles, audit log, tests, CI | Done |
| 1 Catalogue and publishing | Revisions, owner publish and rollback, seed catalogue, public catalogue API, sitemap | Done |
| 2 Brand site | Brand tokens, logo, home, shop, product, story, serving ideas, help and policy pages | Done (copy awaiting owner approval) |
| 3 Store | Basket, server-priced checkout, Razorpay payments and refunds, stock holds, tracking, accounts | Done (Razorpay test keys and owner data needed) |
| 4 Staff app | Inventory, fulfilment, orders, refunds, imports, offers, team screens | Done |
| 5 Finance and reporting | Ledger-based reports, CSV, reconciliation | Done |
| 6 Handover | API specification, runbooks, backup and restore drill, health check, handover pack | Done (staging demonstration and owner inputs pending, see [docs/handover.md](docs/handover.md)) |


## Handover documents

| Document | For |
|---|---|
| [docs/handover.md](docs/handover.md) | Deliverables, acceptance evidence, owner inputs, operating targets, open decisions |
| [docs/environments.md](docs/environments.md) | Development, staging and production on Railway, step by step |
| [docs/deployment.md](docs/deployment.md) | What any host needs, and the release checklist |
| [docs/api.md](docs/api.md), [docs/openapi.json](docs/openapi.json) | API specification: examples, errors and roles |
| [docs/reports.md](docs/reports.md) | Report definitions |
| [docs/runbooks/backup-restore.md](docs/runbooks/backup-restore.md) | Backups, restores and the restore drill |
| [docs/runbooks/rollback.md](docs/runbooks/rollback.md) | Catalogue, ledger, application and data rollback |
| [docs/runbooks/daily-checks.md](docs/runbooks/daily-checks.md) | Daily health, orders and reconciliation |
| [docs/staff-guide.md](docs/staff-guide.md) | Training for each role |
| [docs/sales-import-template.csv](docs/sales-import-template.csv) | Offline sales import template |

## Running it locally

Requires Node 24 or newer. No database install is needed: development uses an
embedded PostgreSQL (PGlite) stored in `./.data/dev`.

```bash
npm install
npm run staff:create -- --email you@example.com --name "Your Name" --role owner
npm run dev
```

`staff:create` prints a temporary password once. Sign in at
`http://localhost:3000/staff/sign-in`, set up an authenticator app, then choose
your own password.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit and database tests (in-memory PostgreSQL) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run db:generate` | Create a migration after changing `src/lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` (a deployment step) |
| `npm run db:seed` | Load the first-batch draft catalogue (safe to re-run; development does this automatically) |
| `npm run staff:create` | Create a staff account |
| `npm run db:status` | Migrations applied versus this release, and the health checks |
| `npm run db:backup` | Back up `DATABASE_URL` (with a manifest of every table) |
| `npm run db:restore -- --file <backup> --to <empty database>` | Restore into an empty database and verify every table |
| `npm run db:drill -- --scratch <empty database>` | Backup, restore and compare, with a report |
| `npm run docs:api` | Regenerate the API docs and import template in `docs/` |

## Website

Pages: `/`, `/shop`, `/shop/podis`, `/shop/pickles`, `/products/{slug}`,
`/about`, `/serving-ideas`, `/help`, `/delivery`, `/returns`, `/privacy`,
`/contact`. Shop search and sort are plain GET forms, so every result has a
shareable URL and works without JavaScript; so does the PIN check on product
pages. Categories with nothing published are left out of the navigation.

- Brand colours and fonts are tokens in `src/app/globals.css`. The logo files in
  `public/brand/` come from the official logo pack; `emblem.svg` is the same
  artwork with the wordmark cropped out by its viewBox.
- Story, serving ideas, help and policy wording lives in `src/content/pages.ts`.
  Every page shows a draft notice and is hidden from search engines until its
  `approved` flag is set after the owner reads it. Gaps that need the owner's
  facts start with `[OWNER]` and are shown as clearly marked placeholders.
- The PIN check on product pages uses the owner's PIN list (see Store).
- Pack photos are owner inputs; product pages show the emblem until they arrive.
- Only production is indexed (`/robots.txt`); other environments ask crawlers to stay away.

## Catalogue

Product text and pack prices each have numbered revisions. A change is saved
as a draft; customers see it only after the owner publishes it, and the owner
can roll back to the previous publication (a reason is required). Edits send
the revision they started from and are refused if someone saved a newer one.
A product can only be published once it has ingredients, storage
instructions, a net weight, and a published MRP and selling price. Rollbacks
never touch stock or existing orders.

| Endpoint | Who |
|---|---|
| `GET /api/catalogue?category=&q=&sort=` | Public. Published products only; empty categories are left out |
| `GET /api/catalogue/{slug}` | Public. The stable product URL that pack QR codes use |
| `GET /sitemap.xml` | Public. Home, non-empty categories, published products |
| `GET /api/admin/catalogue` | Any staff; trade rates only for owner and finance |
| `POST /api/admin/catalogue/import` | Owner, finance. `{ dryRun, rows }`; any bad row stops the commit |
| `GET /api/admin/catalogue/products/{slug}/preview` | Any staff. Draft beside live, plus what blocks publishing |
| `POST /api/admin/catalogue/products/{slug}/revisions` | Owner, marketing. `{ baseRevision, content }` |
| `POST /api/admin/catalogue/packs/{sku}/prices` | Owner, finance. `{ baseRevision, mrpPaise?, sellingPricePaise?, tradeRatePaise?, note? }` |
| `POST …/products/{slug}/publish`, `…/packs/{sku}/prices/publish` | Owner. `{ revision }` |
| `POST …/products/{slug}/rollback`, `…/packs/{sku}/prices/rollback` | Owner. `{ reason }` |
| `GET /api/admin/exports/prices` | Owner, finance. CSV of live and draft prices; audited |

## Store

Pages: `/basket`, `/checkout`, `/orders/{number}`, `/track`, `/account`.
Service code is in `src/lib/store/`; `tests/store.test.ts` runs the commerce
trial against PostgreSQL.

- **Prices** come from the published catalogue on the server; the browser
  basket only holds SKUs and quantities. Shelf prices include GST: each line's
  tax is `round(net × rate / (10000 + rate))`, after any offer. Delivery fees
  are charged as listed per PIN; GST on delivery is not split out yet.
- **A pack sells online** when its product is published, it has a published
  selling price and a GST rate (`POST /api/admin/catalogue/packs/{sku}/settings`),
  the PIN is on the delivery list, and a released, in-date lot has stock.
- **Checkout** sends the quote version and an `Idempotency-Key`. A changed
  total returns 409 with the new quote; a retried request returns the same
  order. Stock is held for `HOLD_MINUTES` (lot rows locked, earliest
  best-before first), so two buyers cannot both get the last pack.
- **Payments** use Razorpay Orders and Checkout. A capture is applied once,
  whether it arrives from the browser, "Check payment status", the webhook
  or the worker, and is written to the finance ledger. The worker releases an
  unpaid hold only after asking Razorpay; money that arrives after the stock
  was sold goes to late-capture review and the owner is emailed.
- **Tracking**: order number plus the checkout email or mobile sends a
  6-digit code to that contact; the reply is the same whether or not they
  matched. **Accounts** sign in with an email code (no passwords), and show
  orders placed with that email, saved addresses, favourites and Buy Again
  at today's price and stock.
- **Messages** (confirmations, codes, owner alerts) are queued in `jobs` and
  recorded in `notifications`. No email/SMS provider is connected yet: in
  development they are printed in the server log.
- **Development** needs no keys: the order page shows a test payment panel in
  place of the Razorpay window, and a worker runs every 30 seconds.

| Endpoint | Who |
|---|---|
| `POST /api/checkout/quote` | Public. `{ lines, pin, couponCode? }` |
| `POST /api/orders` | Public. `Idempotency-Key` header; `{ lines, pin, couponCode?, quoteVersion, contact, address }` |
| `GET /api/orders/{number}` | Order token (`x-order-token`) or the signed-in owner |
| `POST /api/orders/{number}/payment`, `…/payment/confirm`, `…/payment/check` | Same |
| `POST /api/orders/track`, `…/track/verify` | Public, code-based |
| `GET /api/delivery?pin=` | Public |
| `POST /api/hooks/payments` | Razorpay, signed |
| `POST /api/cron/tick` | Scheduler, `CRON_SECRET` |
| `/api/account`, `…/code`, `…/session`, `…/addresses`, `…/favourites`, `…/orders/{number}/buy-again` | Customer |
| `GET/POST /api/admin/lots`, `POST /api/admin/lots/{code}` | Owner, fulfilment. Receive, release, hold |
| `GET/POST /api/admin/delivery/pins` | Owner edits; order staff read |
| `POST /api/admin/catalogue/packs/{sku}/settings` | Owner, finance. GST rate, HSN, delivery rules |
| `GET/POST /api/admin/coupons` | Owner, marketing |
| `GET /api/admin/orders` | Owner, finance, fulfilment |
| `POST /api/admin/refunds` | Owner. `{ reference, operationId, merchandisePaise, taxPaise, shippingPaise?, reason }` |

Before launch the owner supplies: serviceable PINs and fees, each pack's GST
rate and HSN code, real lots, and Razorpay test keys for staging.

## Environments

See `.env.example`. `APP_ENV` is `development`, `staging` or `production`.
Staging and production refuse the embedded database, refuse the development
secret, and set secure cookies. Production refuses Razorpay test keys and
staging refuses live keys. Each environment needs its own database, `AUTH_SECRET` and
provider keys.

## Staff access

Every staff API call checks a server-side session. The session must have passed
both the password and the authenticator code. Roles come from the database:

| Role | Can |
|---|---|
| owner | Everything, including refunds, price exports and staff access |
| finance | Private prices, exports, full reports and CSV, costs, reconciliation, collections, expenses, orders, imports |
| fulfilment | Orders, imports, lots, packing, dispatch and returns |
| marketing | Product text drafts, offer drafts (owner approves), aggregate sales and growth figures (no costs, records or CSV), campaign spend |

Sign-ins, failed attempts, lockouts, exports, imports and refunds are written to
the `audit_events` table. Five wrong passwords lock an account for 15 minutes.

New members are added on the Team screen with a temporary password shown once.
At first sign-in they set up an authenticator and must choose their own
password before anything else works. "Reset access" issues a new temporary
password, clears the authenticator and signs them out everywhere. The last
active owner cannot be disabled or demoted, and nobody can change their own role.

## Staff app

Open `/staff` (not indexed by search engines). Screens show only what the
person's role allows; every action is checked again on the server.

| Screen | What it does |
|---|---|
| Today | Order queues (to pack, payment review, awaiting payment, dispatched) and lots needing attention |
| Orders | Search by order number, channel order id, customer, phone, email, PIN, channel or SKU. The order page shows a timeline of holds, payments, ledger entries, shipments, refunds, returns, messages and staff actions |
| Packing and dispatch | Picks from released, in-date lots, earliest best-before first; a lot put on hold after checkout is replaced by another eligible lot. Dispatch needs a carrier or tracking number, records the actual lots, packer and time, and emails the customer |
| Returns | Each returned pack is either restocked (only into a released, in-date lot) or discarded, with a note |
| Payment review | Payments that arrive after the hold lapsed wait for the owner: keep the order if stock allows, or refund it |
| Refunds | Owner only, website orders paid online; amounts cannot exceed what is left on the order |
| Inventory | Receive lots (they start unreleased), release, hold with a reason, write off or correct counts with a reason. Packs held for orders cannot be written off. Each lot has a full ledger |
| Imports | Phone, WhatsApp, retail and wholesale sales from CSV (template at `/api/admin/imports/template`). Check first (nothing saved), then import. Each order commits on its own; rows get a reason when refused; an order already imported (same channel and channel order id) is refused as a duplicate. `fulfilmentSource`: `dispatch` (packed later), `counter` (handed over now, stock leaves at once) or `none` |
| Catalogue | Edit product text and pack prices as drafts, see what blocks publishing, owner publishes or rolls back; GST rate and HSN per pack |
| Offers | Dated website codes with eligible SKUs, minimum basket, use limit and discount budget. Marketing drafts are inactive until the owner approves |
| Delivery PINs | Serviceable PINs with fee and delivery days; owner edits |
| Team | Owner adds members, changes roles, disables, resets access |
| Reports | Sales and contribution, by SKU, cash and payouts, customers and campaigns. Filters for period, channel, SKU and campaign; every amount opens the records behind it; CSV for owner and finance |
| Finance | Gateway payouts and bank deposits, trade invoices and collections, unit costs, discrepancies, ledger with reversals |

## Finance and reporting

Every report is built from stored records, mainly the append-only ledger
(`finance_events`). Nothing is typed in as a total. Ledger rows are never
edited; a mistake is put right with a reversal row that points at the original.
Money is integer paise, and prices include GST.

**When a sale counts** (dates are IST):

| Item | Counted on |
|---|---|
| Website order | Payment capture date |
| Credit (wholesale) sale | Date of the credit invoice |
| Paid phone, WhatsApp or retail sale | Sale date |
| Refund | Date the refund was created, in the same channel as the sale |
| Restocked return | Cost added back on the date the return was reviewed |
| Courier, packing and gateway fees | The order's sale date |

Net merchandise sales exclude GST and delivery. Gross margin is net sales less
product cost, using the unit cost version in force on the sale date.
Contribution before marketing is gross margin plus delivery revenue, less
courier, packing and gateway fees. If any cost is missing, the report says
"costs incomplete" and lists the gaps instead of treating them as zero.
Contribution is not shown with a SKU filter, because order-level costs cannot
be split by SKU fairly.

**Reconciliation.**
1. Record each gateway settlement with its capture, refund and fee lines. The lines must add up to the amount paid out.
2. Add the bank deposit (UTR) and match it to the payout. If the amounts differ, the match is refused and a discrepancy is opened, so someone can be assigned to it and resolve it.
3. Trade invoices are settled by recording collections. An order becomes paid when nothing is left outstanding.
4. Collections, payouts, deposits, expenses and marketing spend can be reversed with a reason. A payout cannot be reversed while a deposit is matched to it.

| Endpoint | Who |
|---|---|
| `GET /api/admin/reports/{sales\|sku\|cash\|growth}?from=&to=&channel=&sku=&campaign=` | Owner, finance; marketing gets `sales` and `growth` totals only |
| `…?format=csv` | Owner, finance. Audited; cells that could run as spreadsheet formulas are escaped |
| `GET/POST /api/admin/finance/costs` | Owner, finance. Unit cost versions per SKU |
| `GET /api/admin/finance/invoices`, `POST /api/admin/orders/{ref}/collections` | Owner, finance |
| `GET/POST /api/admin/finance/payouts`, `GET …/payouts/{ref}` | Owner, finance |
| `GET/POST /api/admin/finance/deposits`, `POST/DELETE …/deposits/{ref}/match` | Owner, finance |
| `GET/POST /api/admin/finance/discrepancies`, `POST …/discrepancies/{id}` | Owner, finance |
| `GET/POST /api/admin/finance/ledger` | Owner, finance. Recent entries; reverse one with `{ reference, reason }` |
| `POST /api/admin/finance/spend` | Marketing spend: owner, finance, marketing. Other expenses: owner, finance |
| `POST /api/admin/orders/{ref}/parcel-costs` | Owner, finance. Courier and packing cost per parcel (can also be entered at dispatch) |
