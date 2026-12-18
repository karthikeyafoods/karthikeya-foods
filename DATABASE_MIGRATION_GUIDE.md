# Database migration guide

The database schema is defined in `src/lib/db/schema.ts`, and each change is a numbered SQL file in `drizzle/`. Migrations run in order and each runs once; the database records which ones have been applied.

## Rules

1. **Additive only.**
   - Allowed: add tables, columns (nullable or with a default), indexes and enum values.
   - Allowed: relax a constraint.
   - Not allowed: drop or rename tables and columns, or change a column's type in a way that loses data.
   - `tests/ops.test.ts` fails on any destructive statement unless the line is marked `-- destructive: reviewed` after a written review and owner approval.
2. **Old code must keep working on the new schema.** That is what makes rollback a matter of redeploying the previous image.
3. **Never edit a migration that has been applied anywhere.** Make a new one.
4. **Money is integer paise; dates are IST calendar days.** Ledger and audit tables are append-only: corrections are new rows.

## Making a change

```powershell
npx drizzle-kit generate --name short_description
```

Read the generated SQL, then run `npm test` (a fresh database applies every migration from zero) and `npm run docs:api` if routes changed.

## Applying

- **Development (embedded database):** applied automatically on first use, or `npm run db:migrate`.
- **Staging and production:** the container applies pending migrations when it starts, one deploy at a time (`scripts/migrate-deployed.mjs` takes a database lock). To run them by hand: `npm run db:migrate` with `DATABASE_URL` set.
- **Before production:**
  1. Take a backup (`npm run db:backup`, or a database snapshot).
  2. Apply on staging first with a copy of production data.
  3. Check `/api/health` shows migrations "current".

## Migrations in this release

| File | What it adds | Notes |
|---|---|---|
| `0005_order_safety` | 3 columns for job leases, one notification per job, payment safety | Additive |
| `0006_roles_and_locations` | Roles, permissions, locations, counters, staff-location links (5 tables, 4 columns) | Makes `staff_users.role` nullable (old rows keep their value; new staff use `role_key`) |
| `0007_catalogue_fields` | Categories, app settings and 23 product, pack and price fields | Makes `products.category` nullable (replaced by `category_code`; old values kept) |
| `0008_stores_and_pos` | Transfers, shifts, bills, payments, cash movements, invoice sequences, returns (8 tables); location on stock movements and orders | Existing stock rows have no location, which means main/website stock, so behaviour is unchanged |
| `0009_production_and_purchasing` | Materials, material lots and movements, suppliers, purchase orders, goods receipts, supplier invoices and entries, recipes, batches, trade accounts (14 tables) | New ledger kind `supplier_payment` |
| `0010_expense_categories` | `finance_events.category` and `location_id` | Old expenses read as "other", company-wide |

No migration deletes, rewrites or moves existing rows.

## Checks run

- All 11 migrations applied to a fresh embedded database by every test file (21 files, 203 tests).
- Restore drill on the embedded database: backup, restore into an empty database, and every table compared (59 tables, 11 migrations): **passed**.
- Not run in this session: migrations against a real PostgreSQL server and the PostgreSQL restore drill. The PostgreSQL tools are not installed on this computer. CI runs both on every push (`.github/workflows/ci.yml`), so they will run when the branch is pushed.

## If a migration fails in production

1. The container does not start serving; the previous version keeps running if the deploy is rolling. Otherwise, redeploy the previous image.
2. Read the error in the deploy logs (it never contains passwords).
3. Fix forward with a new migration; do not edit the failed one if any statement was applied.
4. If data is damaged, restore from the backup taken before the deploy (`npm run db:restore`, owner approval required) and run `npm run db:drill` afterwards to confirm.
