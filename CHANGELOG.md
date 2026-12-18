# Changelog

## Unreleased: business suite (branch `feature/production-ready-business-suite`)

Not yet committed, pushed or merged. Migrations 0005–0010 are additive.

### Added

- **Roles and stores:**
  - 10 roles with editable permissions and store scope;
  - locations and counters;
  - an admin menu grouped by area.
- **Catalogue:**
  - database categories with Telugu names;
  - more product and pack fields (veg mark, allergens, storage, shelf life, barcode, HSN, online/in-store);
  - private retailer, distributor and minimum prices;
  - bulk actions and CSV;
  - a margin vs markup calculator;
  - the 10-podi launch plan as planning data only.
- **Stores and till (`/pos`):**
  - stock per store and transfers (request, approve, dispatch, receive with damaged/short);
  - barcode billing; cash, UPI, card, split and credit payments with pending/confirmed/failed states;
  - hold/resume/void, returns, shifts, cash drawer and day settlement;
  - invoice numbers per store and financial year;
  - 58/80 mm and A4 receipts.
- **Production:**
  - raw and packaging materials with QC release;
  - confidential recipes with second-person approval;
  - FEFO batches with yield, loss and a cost-complete flag;
  - second-person batch release.
- **Purchasing:**
  - suppliers, purchase orders and goods receipts;
  - supplier invoices, payments (in the ledger), returns with debit notes, reversals and statements.
- **Retailers and wholesale:**
  - accounts with credit limits and terms;
  - a private trade price list;
  - trade invoices from main stock;
  - statements with overdue invoices.
- **Finance:**
  - expenses by category and store;
  - a profit-and-loss report that flags missing costs;
  - supplier payments in the cash report.
- **Website:** admin-managed announcement bar, home-page banners and story line.
- **Oversight:**
  - an audit log search screen;
  - customers;
  - notifications (masked);
  - a settings, health and backup screen.
- **AWS readiness:**
  - certificate-verified database TLS (`DATABASE_CA_FILE`);
  - Docker build arguments for the RDS CA bundle and media URL;
  - a manual-only AWS deploy workflow with rollback;
  - AWS_DEPLOYMENT_GUIDE.md.
- **Documents:** admin, POS, roles, inventory/production, migration, test report, owner inputs, readiness checklist.

### Fixed

- Interrupted background jobs stayed "running" forever; they now have a lease and are picked up again.
- A notification could be recorded twice for the same job.
- Payment and refund retries are idempotent.
- Health now reports stuck jobs and missing payment set-up.
- Invalid `pattern` attributes on some staff forms.
- A lot is written off only when it is empty everywhere, not just in one place.
- Responsive layout: staff screens no longer overflow on phones.

### Changed

- Website stock counts exclude stock held at stores.
- Existing roles (owner, finance, fulfilment, marketing) map to Super Admin, Accountant, Fulfilment and Marketing with the same access as before.

## 1.0 (master `7a839b8`)

Sign-off phases 0–6, Resend email, Railway environments and staff sign-in fixes. See PROJECT_STATUS.md.
