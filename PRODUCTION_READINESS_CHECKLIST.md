# Production readiness checklist

Tick each item before taking real orders. "Owner" items need decisions or values only the owner can give (OWNER_INPUTS_REQUIRED.md).

## Code and tests

- [x] Typecheck, lint, 206 tests and production build pass on the branch (TEST_REPORT.md)
- [x] Migrations 0005–0010 are additive, and the restore drill passes on the embedded database
- [x] Business suite CI passed on e98f4f2, including PostgreSQL restore and container health.
- [x] Business suite merged to master in PR #10.
- [ ] Staging deployed from master and smoke-tested (sign-in, catalogue, test checkout, till bill, transfer, batch, expense, reports)

## Business data (owner)

- [ ] 10 launch podis: prices, GST/HSN, label content, photos, published
- [ ] Avasagingala and Kakarakaya Karam remain unpublished (check)
- [ ] Unit costs entered, so reports are not flagged incomplete
- [ ] Stores, counters, GSTIN and invoice prefixes (only real stores)
- [ ] Staff accounts and roles; staff authenticators set up; the default TEST/trial accounts are not present in production
- [ ] Delivery PINs and fees; policies reviewed
- [x] Homepage default updated for ten podis. Check any administrator override separately.

## Payments and email

- [ ] Razorpay live keys and webhook in production; one real low-value order paid and refunded end to end
- [ ] Email domain verified; order confirmation received at a real inbox
- [ ] `/api/health` (with the cron secret) shows payments "razorpay" and email "resend"

## Security

- [ ] `STAFF_MFA` on (unset) in staging and production
- [ ] Unique `AUTH_SECRET` and `CRON_SECRET` per environment, kept in a secret store
- [ ] Database private; certificate verified (`DATABASE_CA_FILE`) on AWS
- [ ] Only the owner holds Super Admin, plus one emergency Admin
- [ ] Audit log checked after the first day

## Operations

- [ ] Scheduler calling `/api/cron/tick` every minute
- [ ] Uptime alert on `/api/health`; AWS budget alert if on AWS
- [ ] Automatic database backups on, a manual backup taken, and the restore drill run against the production backup
- [ ] Rollback rehearsed once on staging (redeploy the previous image tag)
- [ ] DNS switched in a quiet hour; old host kept until the new one is healthy

## Stores (before opening a counter)

- [ ] Barcode scanner and thermal printer tested with a real bill (58 or 80 mm)
- [ ] Opening stock transferred and received at the store
- [ ] Cashier trained on POS_USER_GUIDE.md; shift open and close rehearsed
- [ ] UPI and card reconciliation process agreed with the accountant
