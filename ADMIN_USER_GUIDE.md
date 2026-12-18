# Admin portal: user guide

Sign in at **/staff/sign-in** with your email, password and authenticator code. The menu shows only what your role allows (see ROLES_AND_PERMISSIONS.md); the server checks again on every action. Lists have search or filters. Actions that cannot be undone ask for confirmation, and corrections need a reason. Older detailed notes for orders and finance are in `docs/staff-guide.md`.

## Overview

**Dashboard (Today)**: order queues (what is waiting to be packed, dispatched or reviewed) and stock to look at (low or expiring).

## Catalogue and stock

- **Products**
  - **Categories**: create, order, show or hide, with English and Telugu names.
  - **Products**: content, ingredients, allergens, veg mark, storage, shelf life, photos and SEO; duplicate a product to start a similar one.
  - **Pack sizes**: SKU, weight, barcode, HSN and whether it is sold online or in store.
  - **Prices**: a change is a draft until published. Each price has MRP, selling price, GST rate, and private retailer, distributor and minimum prices. You can roll back to an earlier published price.
  - **Bulk**: CSV import/export and bulk publish or archive.
  - **Margin calculator**: shows margin (share of the selling price) and markup (share of cost) side by side, because they are not the same number. The retailer margin default is 25% of MRP (Settings).
- **Inventory**: main stock by lot and best-before date; receive, count and write off with reasons.
- **Stock by location and transfers**: stock at every place you may see; request, approve, dispatch and receive transfers (INVENTORY_AND_PRODUCTION_GUIDE.md §6).
- **Production**: batches, materials and confidential recipes (INVENTORY_AND_PRODUCTION_GUIDE.md §3–5).
- **Purchases and suppliers**: suppliers, purchase orders, goods receipts, supplier invoices, payments, returns and statements.

## Sales

- **Online orders**: website, phone and WhatsApp orders; packing, dispatch, delivery, returns and refunds.
- **Customers**: search by name, email or mobile; paid orders and spend. Contact details are private.
- **Store billing (till)**: opens /pos (POS_USER_GUIDE.md).
- **Retailers and wholesale**:
  - accounts with credit limits and payment terms;
  - the private trade price list;
  - trade invoices at the trade price, within the credit limit, from main stock;
  - statements with credit left and overdue invoices.
  - Record payments received under Finance → Trade invoices.
- **Sales imports**: CSV import of offline sales.
- **Stores and locations**: stores, kitchens and warehouses with address, GSTIN, invoice prefix and counters. Add only real places.
- **Delivery management**: serviceable PIN codes and delivery fees.
- **Offers and coupons**: codes, limits and dates.

## Money

- **Finance and accounting**:
  - Payouts and bank: gateway payouts, bank deposits and matching.
  - Trade invoices: collections against them.
  - **Expenses**: record by category and store, filter, total and reverse.
  - Costs: unit cost per pack, with history.
  - Discrepancies.
  - Ledger: reverse a manual entry with a reason. Rows are never edited or deleted.
- **Reports**: sales and contribution, by SKU, cash and payouts (including supplier payments), **profit and loss**, and customers and campaigns. Every report states how figures are counted and lists missing costs; CSV export is audited.

## Website

- **Website management**: announcement bar, up to 6 home-page banners (dates, Telugu text, optional picture) and the story line. Publish only true, approved content.
- **Notifications**: messages sent to customers (addresses masked). "recorded" means email is not set up yet.

## People and security

- **Employees**: add staff, set their role and stores, disable access, and reset sign-in. New staff set their own password and authenticator.
- **Roles and permissions**: adjust what each role may do (Super Admin).
- **Audit log**: search every change by text, action, record, person, store and date; click a row for before and after.
- **Settings, backup and recovery**: business settings (retailer margin), live system health (migrations, background jobs, reconciliation, email and payments set-up) and the backup and restore procedure.

## Daily routine (suggested)

1. Morning: Dashboard; release any batches and material lots waiting for QC.
2. During the day: orders, till, transfers.
3. Evening:
   - close each till shift and check the day settlement;
   - record expenses;
   - check Settings → System health shows "ok".
4. Weekly: supplier and retailer statements, overdue invoices, low materials.
5. Monthly: P&L report, a backup copy and the restore drill.
