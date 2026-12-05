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
| 4 Staff app | Inventory, fulfilment, orders, refunds, imports, marketing screens | Next |
| 5 Finance and reporting | Ledger-based reports, CSV, reconciliation | — |
| 6 Handover | API specification, runbooks, restore demo | — |

Channel order import (`src/lib/commerce.ts`) still keeps its rows in memory;
Phase 4 moves it onto the orders table with the staff screens.

## Running it locally

Requires Node 24 or newer. No database install is needed: development uses an
embedded PostgreSQL (PGlite) stored in `./.data/dev`.

```bash
npm install
npm run staff:create -- --email you@example.com --name "Your Name" --role owner
npm run dev
```

`staff:create` prints a temporary password once. Sign in with
`POST /api/staff/session`, then set up an authenticator app with
`POST /api/staff/mfa/enrol` and confirm it with `POST /api/staff/mfa/verify`.
The staff sign-in screens arrive in Phase 4.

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
| finance | Private prices, exports, full reports, orders, imports |
| fulfilment | Orders, imports, lots (packing screens come in Phase 4) |
| marketing | Offer codes and aggregate report figures |

Sign-ins, failed attempts, lockouts, exports, imports and refunds are written to
the `audit_events` table. Five wrong passwords lock an account for 15 minutes.
