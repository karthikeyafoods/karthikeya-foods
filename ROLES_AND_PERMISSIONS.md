# Roles and permissions

For location-limited roles the server also applies [store and counter restrictions](docs/storefront-launch.md). These take precedence over the default permission matrix.

Every staff screen and every staff API call checks a permission on the server; hiding a menu item is only a convenience. The tables below are generated from `src/lib/roles.ts`, the source of truth.

## How it works

- Each person has one **role**. The Super Admin can adjust a role's permissions under Staff → Roles and permissions; changes are audited.
- **Store scope:** roles marked "Only assigned stores" act only at the stores assigned to the person (Staff → Employees). Main/website stock needs a role that covers all stores.
- **Second person rules (cannot be switched off):**
  - Transfers are approved by someone other than the requester.
  - Material lots are released by someone other than the receiver.
  - Recipes are approved by someone other than the author.
  - Production batches are released by someone other than the person who completed them.
  - The Super Admin is the only exception.
- **Never visible without the right permission:**
  - Retailer, distributor and minimum prices: `catalogue.view_private_prices`.
  - Costs and margins: `costs.view` and `profit.view`.
  - Recipe quantities and method: `production.recipes`.
  - Customer contact details: `customers.view`.
  - None of these appear in public pages or public APIs (covered by tests).
- **Staff sign-in:** password plus authenticator code (`STAFF_MFA` must stay on outside development). Passwords, one-time codes and keys are never written to the audit log.

## Roles

| Role | Stores it covers | What it is for |
|---|---|---|
| Super Admin / Owner (`super_admin`) | All | Everything, including ownership, roles and protected settings. |
| Admin (`admin`) | All | All business management. Cannot change ownership or become Super Admin. |
| Store Manager (`store_manager`) | Only assigned stores | Runs assigned stores: billing, stock, store orders and store summaries. |
| Billing Executive / Cashier (`cashier`) | Only assigned stores | Bills at an assigned counter. No costs, profits, price changes or exports. |
| Inventory Executive (`inventory`) | Only assigned stores | Inward stock, counts, batches, expiry and approved transfers. |
| Production Executive (`production`) | Only assigned stores | Production batches, raw materials, consumption, wastage and finished goods. |
| Accountant / Finance (`accountant`) | All | Finance, expenses, reconciliation, tax reports and financial exports. |
| Packing and Fulfilment (`fulfilment`) | All | Picking, packing, dispatch and returns. |
| Marketing Executive (`marketing`) | All | Offers, product content and aggregate reports. |
| Read-only Auditor (`auditor`) | All | Reads the modules granted to it. Changes nothing. |

## Permissions by role

✓ = included by default. Super Admin and Admin have every permission.

| Area | Permission | store_manager | cashier | inventory | production | accountant | fulfilment | marketing | auditor |
|---|---|---|---|---|---|---|---|---|---|
| Products | View products and pack sizes (`catalogue.view`) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Products | Create and edit products, categories and content (`catalogue.edit_content`) |  |  |  |  |  |  | ✓ |  |
| Products | Publish, archive and roll back products and prices (`catalogue.publish`) |  |  |  |  |  |  |  |  |
| Products | Change prices (draft) (`catalogue.edit_prices`) |  |  |  |  | ✓ |  |  |  |
| Products | See retailer and distributor prices (`catalogue.view_private_prices`) |  |  |  |  | ✓ |  |  |  |
| Products | Export prices (`catalogue.export_prices`) |  |  |  |  | ✓ |  |  |  |
| Products | Import products and prices from CSV (`catalogue.import`) |  |  |  |  | ✓ |  |  |  |
| Products | See purchase and production costs (`costs.view`) |  |  |  |  | ✓ |  |  |  |
| Orders | View online orders (`orders.view`) | ✓ |  |  |  | ✓ | ✓ |  | ✓ |
| Orders | Import offline sales (`orders.import`) |  |  |  |  | ✓ | ✓ |  |  |
| Orders | Cancel unpaid orders (`orders.cancel`) |  |  |  |  |  |  |  |  |
| Orders | Pack, dispatch and record returns (`fulfilment.dispatch`) |  |  |  |  |  | ✓ |  |  |
| Orders | Approve refunds and payment reviews (`refunds.approve`) |  |  |  |  |  |  |  |  |
| Customers | View customers (`customers.view`) | ✓ |  |  |  | ✓ |  |  |  |
| Inventory | Receive stock, lots, counts and adjustments (`inventory.manage`) | ✓ |  | ✓ |  |  | ✓ |  |  |
| Inventory | Request, dispatch and receive stock transfers (`stock.transfer`) | ✓ |  | ✓ |  |  |  |  |  |
| Inventory | Approve stock transfers (`stock.transfer_approve`) |  |  |  |  |  |  |  |  |
| Production | Run production batches and record consumption (`production.manage`) |  |  |  | ✓ |  |  |  |  |
| Production | See and edit confidential recipes (`production.recipes`) |  |  |  |  |  |  |  |  |
| Production | Release or reject production batches (`production.approve`) |  |  |  |  |  |  |  |  |
| Purchases | Suppliers, purchase orders and goods received (`purchases.manage`) |  |  |  |  | ✓ |  |  |  |
| Wholesale | Retailers, trade orders, credit and collections (`wholesale.manage`) |  |  |  |  | ✓ |  |  |  |
| Store billing | Create bills at an assigned counter (`pos.bill`) | ✓ | ✓ |  |  |  |  |  |  |
| Store billing | Give discounts within the allowed limit (`pos.discount`) | ✓ | ✓ |  |  |  |  |  |  |
| Store billing | Approve returns and cancellations, close shifts, settle the day (`pos.manage`) | ✓ |  |  |  |  |  |  |  |
| Delivery | Delivery areas and fees (`delivery.manage`) |  |  |  |  |  |  |  |  |
| Offers | Create and edit offers and coupons (`offers.manage`) |  |  |  |  |  |  | ✓ |  |
| Offers | Approve offers (`offers.approve`) |  |  |  |  |  |  |  |  |
| Finance | Costs, expenses, payouts, deposits and reconciliation (`finance.manage`) |  |  |  |  | ✓ |  |  |  |
| Finance | Record marketing spend (`marketing.spend`) |  |  |  |  | ✓ |  | ✓ |  |
| Finance | See profit and margin (`profit.view`) |  |  |  |  | ✓ |  |  |  |
| Reports | Full financial reports and exports (`reports.full`) |  |  |  |  | ✓ |  |  |  |
| Reports | Aggregate sales reports (`reports.aggregate`) | ✓ |  |  |  | ✓ |  | ✓ | ✓ |
| Website | Banners, featured products and page content (`website.manage`) |  |  |  |  |  |  | ✓ |  |
| Stores | View stores and locations (`locations.view`) | ✓ |  | ✓ | ✓ | ✓ |  |  | ✓ |
| Stores | Create and edit stores, locations and counters (`locations.manage`) |  |  |  |  |  |  |  |  |
| Employees | Add employees, assign roles and stores, reset access (`staff.manage`) |  |  |  |  |  |  |  |  |
| Employees | Edit roles and the permission matrix (`roles.manage`) |  |  |  |  |  |  |  |  |
| Security | Search the audit log (`audit.view`) |  |  |  |  |  |  |  | ✓ |
| Security | Business settings (`settings.manage`) |  |  |  |  |  |  |  |  |
| Security | See backup and health status (`backup.view`) |  |  |  |  |  |  |  |  |


## Recommended assignments at launch (owner to confirm)

| Person | Role |
|---|---|
| Owner | Super Admin / Owner (one account; keep a second Admin for emergencies) |
| Shop counter staff | Billing Executive / Cashier, assigned to their store |
| Store in-charge | Store Manager, assigned to their store |
| Kitchen | Production Executive |
| Accounts | Accountant / Finance |

Names and assignments are owner inputs (see OWNER_INPUTS_REQUIRED.md).
