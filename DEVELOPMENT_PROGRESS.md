# Development progress: production-ready business suite

Branch: `feature/production-ready-business-suite` (local, from `master` at `7a839b8`).
Nothing on this branch has been committed, pushed, merged or deployed yet.

The assignment is the owner's 15-phase brief (17–18 Dec 2026). This file is
updated after each phase, so any assistant (Claude or ChatGPT) can resume.
"Done" here means implemented and covered by passing automated tests. Anything
else is marked as partial or not started.

## Order of work

Phases are worked in dependency order, not their numbering:

1. Phase 1 (fixes), because later work builds on orders, payments and jobs.
2. Phases 5 and 6 (roles, permissions, locations), because every new module needs them.
3. Phases 3 and 4 (dynamic catalogue), because POS, inventory and purchases need variants and categories.
4. Phases 8, 7 and 9 (inventory and production, POS, purchases and wholesale).
5. Phases 10, 2, 11 and 12 (reports, admin portal shell, website, audit screen).
6. Phases 13, 14 and 15 (AWS readiness, QA, documentation).

## Checklist

| Phase | State |
|---|---|
| 1. Fix existing technical issues | **Done** (see below) |
| 2. Admin portal | **Partial:** grouped sidebar in the owner's order, showing only built modules the person may open; phone and tablet menu. Remaining modules appear as they are built |
| 3. Dynamic products and categories | **Done** (migration 0007, server, screens, tests). Image *upload* to S3 is Phase 13; photos are image addresses until then |
| 4. Initial catalogue and margin calculator | **Done.** Owner inputs listed below (two product names, prices, GST, costs) |
| 5. Role-based access control | **Done** (server rules, migration, matrix screen, tests). Store-level checks are applied as each store module is built |
| 6. Multi-store and locations | **Done for stock and sales:** locations, counters, staff assignment, per-location stock, transfers (request → approve → dispatch → in transit → receive, with shortage, damage and history) and a consolidated stock view. Per-store expenses and balances come with Phase 10 |
| 7. POS billing | **Done** (migration 0008, server, `/pos` screen, tests, browser-checked on desktop and phone). Not verified: a real barcode scanner and thermal printer (owner to test on the counter hardware) |
| 8. Inventory and production | Done: materials with quality release, confidential recipes with second-person approval, batches (FEFO issue, yield, loss, cost with an incomplete flag, second-person release). Tested and browser-checked with TEST data. Real recipes, costs and suppliers are owner inputs |
| 9. Purchases, suppliers, wholesale | Done: suppliers, purchase orders, goods receipts, supplier invoices, payments (in the ledger), returns with debit notes, reversals, statements; retailer and distributor accounts, private trade prices, credit limits, trade invoices, statements with overdue. Tested; screens browser-checked |
| 10. Finance and reporting | Done: expenses with category and store (Finance → Expenses), profit-and-loss report with missing-cost flags, supplier payments in the cash report. Builds on the existing paise ledger, reversals and single income recognition. Tested; screens to be browser-checked with phases 11–12 |
| 11. Customer website and branding | Done: admin-managed announcement bar, home banners (dates, Telugu text, safe links, picture descriptions) and story line; logo and palette unchanged; nothing pre-filled. Tested and browser-checked |
| 12. Security and audit | Done: searchable audit log screen (text, action, record, person, store, dates, pages, before/after), customers list, masked notifications list, settings/health/backup screen. Tested and browser-checked |
| 13. AWS deployment readiness | Prepared, not deployed: database certificate verification (DATABASE_CA_FILE), optional CA bundle and media URL in the image, manual-only GitHub Actions deploy with rollback, AWS_DEPLOYMENT_GUIDE.md with GoDaddy DNS and a cost comparison from official prices (unconfirmed prices listed, not guessed). No AWS resources created |
| 14. Testing and QA | Done locally: typecheck, lint, 203/203 tests, build, migrations from zero, docs:api, restore drill (embedded DB), browser at 375/768/1280 px. Not run here: PostgreSQL server migrations and drill, Docker build (tools not installed; CI runs them on push). See TEST_REPORT.md |
| 15. Documentation and handover | Done: all requested documents written or updated; API docs regenerated |

## Phase 1: findings and fixes

Each finding was checked against the code before it was changed.

| # | Finding | Verdict | Fix | Test (`tests/order-safety.test.ts` unless noted) |
|---|---|---|---|---|
| 1 | Fully refunded orders could be packed or dispatched | Confirmed | Pack and dispatch refuse `refundStatus = full` (`refunded`). A full refund on an unsent order cancels it and releases its held stock | "cancels a fully refunded unsent order…", "refuses to dispatch … already being packed" |
| 2 | A payment after cancellation revived the order | Confirmed: it re-held stock, marked it paid and queued the confirmation email | The capture is recorded in the ledger, the order goes to payment review with a refund note, the owner is alerted, no stock is held and no confirmation is sent. "Keep it" is refused for a cancelled order | "a payment that arrives after cancellation" |
| 3 | Duplicate refund submissions | Confirmed: two identical requests at once could both call the provider | One request claims the refund (`refunds.submit_claimed_at`, 5-minute lease). Others get it back as "requested" and send nothing. After the lease, the provider is asked first (`findRefund`) | "sends one refund when the same request arrives twice", "never refunds twice after a dropped connection…" |
| 4 | Payment order creation and retry not concurrency-safe | Confirmed: two retries at once could each create a provider order and overwrite each other | The provider order id is stored only if none is set yet; the loser uses the stored one | "keeps one provider order when two retries race" |
| 5 | Coupon not rechecked when an expired order is retried | Confirmed: the use count went up without checking limit, dates, approval or budget | `reclaimCoupon` checks everything under a row lock; if the code can no longer be used, the retry is refused (`coupon_unavailable`) and the new hold is rolled back. A payment that has already been taken is honoured | Three tests under "an expired order's offer code…" |
| 6 | Payment, inventory and fulfilment inconsistencies | Confirmed in three places: payment after cancellation (2), full refund leaving stock held forever (1), and accepting a review on a cancelled or refunded order | Fixed by 1 and 2, plus `resolveReview` refuses cancelled or refunded orders | Tests above, and "never marks a paid order cancelled…" |
| 7 | Unpaid, cancelled or refunded orders fulfilled | Unpaid was already blocked; refunded was not | One `fulfilmentBlocker` check for pack and dispatch | Under 1 |
| 8 | Interrupted jobs never recovered | Confirmed: a job whose run was cut off stayed "running" forever | Jobs have a 5-minute lease (`jobs.locked_until`); an expired lease is claimed again. Notifications are recorded once per job (`notifications.job_id`, unique), and email keeps its per-job idempotency key | "re-runs a job left running past its lease…", "does not take a job another worker is still running" |
| 9 | No monitoring for stuck jobs | Confirmed | `/api/health` reports `jobs.stuck` and raises a problem; failed and overdue jobs were already reported | Same test |
| 10 | Production checkout without payment configuration | Already safe: no keys means no gateway, and orders are refused (`payments_unavailable`) | Health now shows `payments` and raises a problem when it is not configured | "reports how payments are set up" |
| 11 | Staging test keys, production live keys | Already enforced in `src/lib/env.ts` | None needed | `tests/env.test.ts` (existing) |
| 12 | Tracking OTP by SMS was promised but never sent | Confirmed | Codes by email only. A mobile number gets `email_required` with a plain message. Page text and the API spec were updated | "tracking codes go by email only" |
| 13 | Email confirmation, status, refund messages, retries | Verified | No change | `tests/email.test.ts`, `tests/store.test.ts` (existing) |
| 14 | Hold expiry, release, late payment, last-pack race | Verified | No change | `tests/store.test.ts` (existing) |
| 15 | Regression tests | Done | 15 new tests | All 138 tests pass |

**Database migration:** `drizzle/0005_order_safety.sql`. It only adds three
nullable columns and one unique constraint, so it is backward-compatible.

**Known limit:** Razorpay refund calls carry the operation id in `notes`, and
`findRefund` searches the payment's last 100 refunds. If the provider takes
longer than the 5-minute lease to list a refund it has made, a retry after the
lease could send it again. The real gateway's behaviour must be checked in
staging with test keys.

**Checks run:** `npx tsc --noEmit`, `npx eslint src tests`, `npx vitest run`
(14 files, 138 tests) and `npm run docs:api`.

## Phases 5 and 6: roles, permissions and locations

**Model.**
- `roles` and `role_permissions` (the editable matrix).
- `staff_users.role_key`. The old `role` column stays for older releases and is now nullable.
- `locations`, `staff_locations` and `billing_counters`.
- `audit_events.actor_role_key` and `audit_events.location_id`.
- Migration: `drizzle/0006_roles_and_locations.sql`. It loads the ten default roles and their default permissions, and moves existing staff (owner → super_admin, finance → accountant, fulfilment → fulfilment, marketing → marketing).
- Every permission name from before this release is unchanged.

**Server rules** (`src/lib/auth/staff.ts`, `src/lib/store/access.ts`):
- Permissions are read from the database on every request, so a matrix change applies at once.
- The Super Admin has every permission and its role cannot be edited.
- Only a Super Admin grants or removes Super Admin or Admin, edits the Admin role, or changes a Super Admin's or Admin's access.
- Nobody but a Super Admin edits the role they hold, and nobody grants or removes a permission they lack.
- At least one active Super Admin is kept. Ownership is handed over by making another person Super Admin, who then changes the first.
- Roles are scoped "all" or "assigned" locations; `canUseLocation` and `locationRefusal` are the checks for every store-level action.

**Screens:** Employees (`/staff/team`), Roles and permissions (`/staff/roles`), Stores and locations (`/staff/locations`).

**Tests:** `tests/access.test.ts` (15 tests):
- the defaults match the code
- a real migration of legacy staff
- legacy permissions preserved
- cashier and auditor limits
- matrix changes applied live
- Super Admin implicit access
- escalation and ownership rules
- last Super Admin protection
- audit records
- location validation and isolation

**Browser check** (production build, TEST database): added a TEST store and a TEST cashier assigned to it; the menu shows only built modules. Found and fixed a cramped permission grid, role ordering, and invalid input patterns (also present before this branch on the lot-code and offer-code fields).

**Not done yet:** the location picker on screens that act at a location (POS, stock, transfers) comes with those modules.

## Phase 3: products and categories

**Migration `drizzle/0007_catalogue_fields.sql`** (additive):
- New `categories` table, seeded with Podis (`podi`, /shop/podis), Pickles (`pickle`, /shop/pickles), Masalas (`masala`) and Combo Packs (`combo`). Masalas and Combo Packs have no customer description: the owner adds it.
- `products.category_code`, backfilled from the old `category` column. That column is now nullable and kept for older releases.
- New product flags: featured, bestseller, online, in store.
- New text fields, in drafts as before: Telugu name, Telugu description and Telugu ingredients; veg mark; nutrition; usage (English and Telugu); shelf life; manufacturer/licence text; photos; label artwork.
- New pack fields: barcode (unique), size label, online and in-store flags, low-stock alert.
- New private prices: distributor rate and minimum price.
- New `app_settings` table, holding `retailer_margin_bp` = 2500.

**Rules:**
- Categories nest without loops.
- A parent category can't be closed while it has open subcategories.
- A closed category hides its products.
- Import accepts any open category, and rejects reused barcodes.
- A veg mark is now required before publishing.
- The minimum price may not be above the selling price.
- A product or pack switched off online, an archived pack, or a closed category can't be bought, even from an old basket (`listedOnline` in `src/lib/store/quote.ts`).
- Duplicating a product creates a draft with new SKUs; it copies no barcodes, stock or costs.
- Bulk archive needs `catalogue.publish`.
- The CSV export guards against spreadsheet formulas. This also fixes the existing price export.

**Customer site:**
- Category pages, navigation, sitemap and home page now read categories from the database.
- Product pages show the Telugu name and text, the veg mark, shelf life, how to use, nutrition, manufacturer text and photos, each only when set.

**Private data:** retailer, distributor and minimum prices, costs, barcodes and label artwork never appear in public responses (tested).

**Staff screen (Products):**
- Search, category and status filters, sort, and 20 per page.
- Select products for bulk changes.
- Category manager, CSV import with a preview, and CSV export.
- Pack add, details and archive; product settings, duplicate, and every new text field.

**Tests:**
- `tests/catalogue-admin.test.ts` (17 tests).
- A checkout regression test in `tests/store.test.ts`.
- The shop URL mapping test moved from a hard-coded table to the database (same assertions).

## Phase 4: launch catalogue and margins

**Launch plan** (`FIRST_BATCH` in `src/lib/catalogue.ts`):
- 10 podis × 20 packs × 100 g = 200 packs, 20 kg.
- Avasagingala and Kakarakaya Karam stay drafts, with no planned packs.
- This replaces the sign-off's 12 × 20 = 240. The test was updated to the new plan and now also checks totals, membership and the held-back pair.
- The numbers are for planning only. A test proves seeding creates no lots or stock movements.

**Existing databases:**
- `npm run catalogue:launch-plan` previews the change; adding `-- --apply` writes it.
- It changes only planned packs and is audited.
- It warns if a held-back product is published.

**Margins** (`src/lib/margin.ts`):
- Retailer price comes from the MRP and the margin setting (default 25%, changed in Products → Margin calculator by people with `settings.manage`).
- Margin and markup are shown separately: a 25% margin is a 33.3% markup.
- Profit is calculated after GST.
- A missing cost or GST rate is reported as missing, never guessed.

**Owner inputs** (not invented):
- Your list names "Coconut Putnalu" and "Usiri Karam"; the catalogue has "Coconut Karam" and "Usiri Podi". Confirm these are renames: names can be changed in Products, and web addresses stay the same.
- MRP and selling price for every launch podi except Palli Karam (₹139 MRP on its label).
- GST rate and HSN code per pack.
- Ingredients, allergens, storage, shelf life, veg mark and nutrition as printed on the labels.
- Unit costs.
- Telugu names and descriptions for the categories.

## Phases 6 and 7: store stock, transfers and the till

Migration `0008_stores_and_pos.sql` (additive): `stock_movements.location_id` and `transfer_id`, `orders.location_id`, two new movement kinds, and new tables `stock_transfers`, `stock_transfer_lines`, `pos_shifts`, `pos_bills`, `pos_payments`, `cash_movements`, `invoice_sequences`, `pos_returns`. Existing rows keep `location_id` null, which means main stock, so the website behaves exactly as before.

**How stock is kept apart**
- Main stock (location null) is what the website sells. Every website stock total now counts only main stock (`inventory.ts`, `fulfilment.ts`); a test checks that store shelves never appear in website availability.
- A store's stock of a lot is the sum of that lot's movements at the store. Stock reaches a store only by transfer.
- A lot is marked written off only when no place still holds packs from it.

**Transfers** (`src/lib/store/stores.ts`, `/staff/stock`)
- Request (anyone with `stock.transfer` assigned to one end) → approve or reject (`stock.transfer_approve`, sending side, not your own request unless Super Admin) → dispatch (earliest expiry first, released and in-date only, all lines or nothing) → receive (good, damaged; the rest is short; only good packs go on the shelf). Cancel before dispatch with a reason. Every step is audited.

**Till** (`src/lib/store/pos.ts`, `/pos`, `/pos/receipt`)
- Shifts: one open shift per counter, opening float, pay-in and pay-out with reasons, close with counted cash (a note is required when it differs), held bills must be finished first.
- Bills: scan or search; published selling price; discounts need `pos.discount`; below a pack's minimum price and credit sales need `pos.manage`.
- Payments: cash (with change), UPI and card (pending until the cashier marks received or failed; failed attempts are kept but do not count), split, credit (named customer).
- Completion is one transaction: stock from this store's shelf (earliest expiry first, rows locked), the next invoice number for the store and financial year (`<prefix>/2026-27/00001`), the retail order and lines, payments, drawer cash and one ledger entry (`collection`, or `credit_invoice` for credit). The till sends a client key; repeating it returns the same bill and never takes stock or money twice.
- Hold, resume and void (with a reason). Returns (`pos.manage`, open shift at that store): never more than sold, good packs back on the shelf, refund recorded once in the ledger and against the drawer for cash.
- Day settlement: bills, takings and refunds by method, each shift's expected and counted cash.
- Receipts: 58 mm, 80 mm and A4 (save as PDF from the print dialog). "TAX INVOICE" is printed only when the store has a GSTIN; otherwise "INVOICE".

**Checked**
- `tests/pos.test.ts`: 14 tests.
- Browser, production build, TEST data:
  - The full transfer flow, including a damaged pack.
  - A split UPI and cash bill with change.
  - The 80 mm and A4 receipts.
  - Day settlement.
  - The till on a phone-sized screen.
- Fixed during the check:
  - Shelf counts not refreshing after a sale.
  - The next payment amount ignoring a pending UPI.
  - Receipt column spacing.
  - The default transfer destination.

**Owner inputs**
- Each store's GSTIN, address, phone and invoice prefix.
- Whether stores issue tax invoices.
- Minimum prices per pack, if any.
- Who may sell on credit.
- The counter hardware, to test: barcode scanner model, thermal printer width.

## Phases 8 and 9: production, purchasing and trade

Migration `0009_production_and_purchasing` (additive only) adds materials, material lots and movements, suppliers, purchase orders and lines, goods receipts, supplier invoices and entries, recipes and lines, production batches and their materials, and trade accounts. The ledger gains the `supplier_payment` kind.

What it does:

- **Materials** (raw and packaging, in g, ml or pieces). Every lot waits for quality release; the person who received it cannot release it (Super Admin excepted). Only released, in-date lots are used, earliest expiry first.
- **Recipes** are confidential: quantities and method are visible only with `production.recipes`. A new version is a draft until a different person approves it; the old version is retired. The audit log records that a recipe changed, never its quantities. The system never fills in quantities.
- **Batches**: planned from the approved recipe, scaled to the packs wanted. Starting a batch issues every material or none. Completing it records packs made, loss against the recipe yield, and a finished lot that is **not** sellable. A different person releases it (or rejects it; rejected packs are written off). Cost per pack is shown only with `costs.view` and is marked **incomplete** when any material lot has no cost or labour/overhead is missing. Batch cost is never copied into the product's cost automatically.
- **Purchasing**: purchase orders (draft → approved → partly received/received, or cancelled with a reason), goods receipts against an order (cost prorated from the order) or without one, supplier invoices (once per supplier invoice number, due date from terms), payments (idempotent by reference, also written to the money ledger as `supplier_payment`), returns with a debit note, reversal of a payment or debit note, and a running statement with overdue invoices.
- **Retailers and distributors**: accounts with an optional credit limit (no limit = no credit) and payment terms; a private trade price list; trade invoices at the trade rate, from main stock, earliest expiry first, refused past the credit limit, recorded once in the ledger; statements with a running balance, credit left and overdue invoices. Trade prices never appear in public APIs or pages (checked by the existing privacy tests plus `tests/production.test.ts`).

Screens: Staff → Production (batches, materials, recipes), Purchases and suppliers, Retailers and wholesale.

Checks: `tests/production.test.ts` (6 tests); full suite 193/193; typecheck and lint clean; browser check on the production build with TEST data (purchase order, goods receipt, release of two lots, recipe approval, a 20-pack batch made as 19 with 100 g loss, cost flagged incomplete, release).

Owner inputs: real recipes and yields, material costs, labour and overhead per batch, suppliers and their terms, retailer and distributor rates, credit limits and terms.

## Phase 10: finance and reporting

The ledger was already append-only, in paise, with reversals and one recognition rule per sale (website on capture, credit and trade on invoice, other paid sales on their sale date). This phase adds:

- Migration `0010_expense_categories` (additive): `finance_events.category` and `finance_events.location_id`.
- **Expenses** with a category (rent, salaries, power/gas/water, transport, repairs, professional fees, licences, bank charges, office, software, other) and an optional store. "Other" needs a note. A bill number stops double entry. Reversal keeps the category and store. Finance → Expenses lists, filters (dates, category, store) and totals them; store-scoped staff see only their stores.
- **Profit and loss** (Reports → Profit and loss, `reports.full`): net sales, product cost, gross margin, delivery, courier, packing, gateway fees, contribution, marketing, expenses by category, operating result. Collections and supplier payments are cash movements and are not counted again. Missing product, courier, packing or gateway costs are listed and the report says costs are incomplete. It is a management view, not a statutory statement.
- **Cash report** now shows what was paid to suppliers.

Checks: `tests/finance-reports.test.ts` (2 tests); full suite 195/195.

Owner inputs: real expenses, unit costs per pack, and whether the accountant wants different expense headings.

## Phases 11 to 13: website content, oversight and AWS readiness

- **Website** (Staff → Website management, `website.manage`): announcement bar (English and Telugu, optional link), up to 6 home-page banners (title and text in both languages, optional picture with a required description, button link, show-from/until dates, order), and the home-page story line. Links must be a page on the site or `https://`; `javascript:`, `data:` and `//` links are refused. Everything starts empty and every save is audited with before and after. The screen reminds editors not to publish unreal claims, certifications or reviews.
- **Audit log** (`audit.view`): search by text, action prefix, record type, person, store and IST dates; 50 a page; before/after shown on click. `%` and `_` are searched literally.
- **Customers** (`customers.view`), **Notifications** (`settings.manage`, addresses masked) and **Settings, backup and recovery** (business settings, live health checks, backup and restore procedure). The screen does not claim to know when the last backup ran.
- **AWS readiness**: `src/lib/db/tls.ts` (CA-verified TLS for the app, migrations and pg_dump/pg_restore; refuses a conflicting `sslmode`), Dockerfile build arguments `DB_CA_BUNDLE_URL` and `NEXT_PUBLIC_MEDIA_BASE_URL`, `.github/workflows/deploy-aws.yml` (manual dispatch only, OIDC role with no stored keys, environment approval, moving environment tag, health check, rollback by tag), and `AWS_DEPLOYMENT_GUIDE.md`.

Checks: `tests/website-audit.test.ts` (5), `tests/db-tls.test.ts` (3); browser check of website content (public announcement and banner), audit log, P&L and expenses on the production build with TEST data. The deploy workflow has not been run (it needs AWS resources that do not exist yet).

Owner inputs: real announcement and banner content, photos, choice of hosting option, AWS account, budget alert amount, and GoDaddy access for DNS changes.
