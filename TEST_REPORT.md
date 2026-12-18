# Test report

Branch `feature/production-ready-business-suite` (from master `7a839b8`), 2026-12-18. All data used is TEST data in throwaway databases; no live system was touched.

## Summary

| Check | Result |
|---|---|
| Typecheck (`npm run typecheck`) | Passed |
| Lint (`eslint src tests scripts`) | Passed, 0 warnings |
| Unit and integration tests (`npm test`) | **203 passed, 0 failed** (21 files) |
| Production build (`npm run build`) | Passed |
| Migrations from zero (embedded PostgreSQL) | Passed (11 migrations) |
| API spec check and docs (`npm run docs:api`) | Passed; docs regenerated |
| Restore drill (embedded database) | **Passed**: 59 tables and 194 rows match after restore |
| Migrations and restore drill on a real PostgreSQL server | **Not run here** (no PostgreSQL tools on this computer); CI runs both on push |
| Docker image build | **Not run here** (Docker not installed); CI builds the image, migrates an empty database and checks health on push |
| Browser: desktop (1280), tablet (768) and mobile (375) | Passed: no page wider than the screen on 20 pages, signed in (after one fix, below) |

No test was removed, skipped or loosened. Existing tests changed only where the behaviour was meant to change (new catalogue fields and roles), and each change keeps or tightens the original check.

## Tests by file

| File | Tests | Covers |
|---|---|---|
| access.test.ts | 15 | Roles, permissions, store scope, staff management |
| api-spec.test.ts | 4 | Every route documented; permissions and error codes match the code |
| catalogue-admin.test.ts | 17 | Categories, product fields, bulk, CSV, margin vs markup, launch plan |
| catalogue-store.test.ts | 18 | Drafts, publishing, rollback, private prices kept out of public data |
| catalogue.test.ts | 6 | Public catalogue |
| crypto.test.ts | 6 | Hashing and tokens |
| db-tls.test.ts | 3 | Database certificate verification rules |
| email.test.ts | 6 | Email sending without leaking codes |
| env.test.ts | 6 | Settings validation |
| finance-reports.test.ts | 2 | Expenses by category and store, P&L counts income once, supplier payments are cash |
| finance.test.ts | 14 | Ledger, payouts, deposits, reversals |
| operations.test.ts | 16 | Jobs, notifications, health |
| ops.test.ts | 6 | Backups, fingerprints, additive migrations |
| order-safety.test.ts | 15 | Payment and refund idempotency, job leases, health |
| pos.test.ts | 14 | Transfers, website isolation, bills once only, split/failed payments, discounts, hold/void, returns, shifts, settlement |
| production.test.ts | 6 | Material QC, recipes, FEFO batches, rejection, purchasing, trade credit |
| schema.test.ts | 5 | Schema rules |
| site.test.ts | 9 | Public pages |
| staff-auth.test.ts | 9 | Staff sign-in, MFA, sessions |
| store.test.ts | 21 | Checkout, stock holds, orders |
| website-audit.test.ts | 5 | Website content safety, audit search, customers, masking |

## Browser checks (production build, TEST data)

- **Stores and till**:
  - transfer approve → dispatch → receive (12 sent, 11 received, 1 damaged);
  - open shift; barcode scan; split UPI + cash; bill `TS1/2026-27/00001`;
  - 80 mm and A4 receipts with correct GST; day settlement.
- **Production and purchasing**: purchase order → goods receipt (cost from the order) → release of two lots → recipe approval → batch of 20 planned, 19 made, 100 g loss, cost flagged incomplete → release.
- **Wholesale and purchases screens**: load with TEST accounts; no console errors.
- **Finance**: expense by category and store; P&L shows net ₹245.71 from the till sale, rent ₹15,000, and the missing product cost flagged.
- **Website**: announcement bar and banner appear on the public home page; logo and colours unchanged; the change is in the audit log.
- **Responsive**: 20 pages at 375 px, 15 at 768 px and 11 at 1280 px.

## Defects found and fixed during testing

| Found | Fix |
|---|---|
| Till shelf counts did not refresh after a sale | Reload the counter catalogue after each bill |
| Payment suggestion ignored a pending UPI amount | The open amount counts pending payments; it excludes failed ones |
| Receipt columns ran together | Padded receipt table cells |
| Transfer "To" default and a store manager could not choose main stock as the source | Fixed defaults; main stock is always offered |
| Audit filters overflowed at mid widths | Filters wrap in 2 or 4 columns |
| 8 staff screens wider than a phone screen (tables pushed the page wide) | Grid children in the staff area may shrink; tables scroll inside their box |
| P&L showed its counting note twice | Removed the duplicate |
| Lint warning (unused variable) in purchasing | Removed |

## Not verified

- Real barcode scanner and thermal printer hardware.
- Razorpay live payments, and Resend live email on the karthikeyafoods.com domain.
- PostgreSQL server migrations, the PostgreSQL restore drill and the Docker build on this computer (CI covers them once the branch is pushed).
- The AWS deploy workflow: it needs AWS resources that do not exist yet.
- Telugu text rendering was checked for the announcement only, not across all pages.
- Load and performance testing.
