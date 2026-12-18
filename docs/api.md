# Karthikeya Foods API

Generated from `src/lib/api-spec.ts` by `npm run docs:api`. Do not edit by hand. The machine-readable version is [openapi.json](openapi.json).

- Money is integer **paise** (₹1 = 100) and prices include GST. Dates are IST, `YYYY-MM-DD`.
- Errors look like `{ "error": { "code": "invalid_fields", "message": "…", "fields": { … } } }`. The code is stable; the message is for people.
- Browser writes must come from the site's own origin (`cross_site` otherwise).
- Staff calls use the cookie from staff sign-in (password, then authenticator code). Roles are checked on the server on every call.
- Response examples show the main fields; responses may carry more.
- Every example value is TEST data.

## Roles and permissions

Each staff call needs one permission. Which roles have it is set in Staff → Roles; the table shows the defaults a new installation starts with. The Super Admin always has every permission.

| Permission | Allows | Default roles |
|---|---|---|
| `catalogue.view` | View products and pack sizes | super_admin, admin, store_manager, cashier, inventory, production, accountant, fulfilment, marketing, auditor |
| `catalogue.edit_content` | Create and edit products, categories and content | super_admin, admin, marketing |
| `catalogue.publish` | Publish, archive and roll back products and prices | super_admin, admin |
| `catalogue.edit_prices` | Change prices (draft) | super_admin, admin, accountant |
| `catalogue.view_private_prices` | See retailer and distributor prices | super_admin, admin, accountant |
| `catalogue.export_prices` | Export prices | super_admin, admin, accountant |
| `catalogue.import` | Import products and prices from CSV | super_admin, admin, accountant |
| `costs.view` | See purchase and production costs | super_admin, admin, accountant |
| `orders.view` | View online orders | super_admin, admin, store_manager, accountant, fulfilment, auditor |
| `orders.import` | Import offline sales | super_admin, admin, accountant, fulfilment |
| `orders.cancel` | Cancel unpaid orders | super_admin, admin |
| `fulfilment.dispatch` | Pack, dispatch and record returns | super_admin, admin, fulfilment |
| `refunds.approve` | Approve refunds and payment reviews | super_admin, admin |
| `customers.view` | View customers | super_admin, admin, store_manager, accountant |
| `inventory.manage` | Receive stock, lots, counts and adjustments | super_admin, admin, store_manager, inventory, fulfilment |
| `stock.transfer` | Request, dispatch and receive stock transfers | super_admin, admin, store_manager, inventory |
| `stock.transfer_approve` | Approve stock transfers | super_admin, admin |
| `production.manage` | Run production batches and record consumption | super_admin, admin, production |
| `production.recipes` | See and edit confidential recipes | super_admin, admin |
| `production.approve` | Release or reject production batches | super_admin, admin |
| `purchases.manage` | Suppliers, purchase orders and goods received | super_admin, admin, accountant |
| `wholesale.manage` | Retailers, trade orders, credit and collections | super_admin, admin, accountant |
| `pos.bill` | Create bills at an assigned counter | super_admin, admin, store_manager, cashier |
| `pos.discount` | Give discounts within the allowed limit | super_admin, admin, store_manager, cashier |
| `pos.manage` | Approve returns and cancellations, close shifts, settle the day | super_admin, admin, store_manager |
| `delivery.manage` | Delivery areas and fees | super_admin, admin |
| `offers.manage` | Create and edit offers and coupons | super_admin, admin, marketing |
| `offers.approve` | Approve offers | super_admin, admin |
| `finance.manage` | Costs, expenses, payouts, deposits and reconciliation | super_admin, admin, accountant |
| `marketing.spend` | Record marketing spend | super_admin, admin, accountant, marketing |
| `profit.view` | See profit and margin | super_admin, admin, accountant |
| `reports.full` | Full financial reports and exports | super_admin, admin, accountant |
| `reports.aggregate` | Aggregate sales reports | super_admin, admin, store_manager, accountant, marketing, auditor |
| `website.manage` | Banners, featured products and page content | super_admin, admin, marketing |
| `locations.view` | View stores and locations | super_admin, admin, store_manager, inventory, production, accountant, auditor |
| `locations.manage` | Create and edit stores, locations and counters | super_admin, admin |
| `staff.manage` | Add employees, assign roles and stores, reset access | super_admin, admin |
| `roles.manage` | Edit roles and the permission matrix | super_admin, admin |
| `audit.view` | Search the audit log | super_admin, admin, auditor |
| `settings.manage` | Business settings | super_admin, admin |
| `backup.view` | See backup and health status | super_admin, admin |

## Catalogue

### `GET /api/catalogue`

Published products for the shop listing.

**Who:** Public

**Query:** `category`: podi or pickle; `q`: Search, including aliases such as karam, pachadi, uragaya; `sort`: featured, price-asc, price-desc or name

**200:** Published products only, with the filters as applied. Trade rates and costs are never included.

```json
{
  "categories": [
    "podi",
    "pickle"
  ],
  "filters": {
    "category": "podi",
    "q": null,
    "sort": "featured"
  },
  "products": [
    {
      "slug": "palli-karam-podi",
      "category": "podi",
      "name": "Palli Karam Podi",
      "revision": 3,
      "fromPricePaise": 12900,
      "variants": [
        {
          "sku": "KF-PALLI-100",
          "mrpPaise": 13900,
          "sellingPricePaise": 12900
        }
      ]
    }
  ]
}
```

**Errors:** 

### `GET /api/catalogue/{slug}`

One published product (the URL pack QR codes use).

**Who:** Public

**200:** The product. A draft answers 404 exactly like an unknown slug.

```json
{
  "product": {
    "slug": "palli-karam-podi",
    "name": "Palli Karam Podi"
  }
}
```

**Errors:** `not_found` (404)

## Store

### `GET /api/delivery`

Can we deliver to this PIN, and for how much.

**Who:** Public

**Query:** `pin`: 6-digit PIN code

**200:** `status` is serviceable or unserviceable; an invalid PIN answers 400 with `{ status: "invalid" }`.

```json
{
  "status": "serviceable",
  "pin": "500001",
  "feePaise": 4000,
  "etaDays": 3
}
```

**Errors:** 

### `POST /api/checkout/quote`

Price a basket on the server.

**Who:** Public

Rechecks price, stock and delivery each time. Send the returned quoteVersion when placing the order.

**Request:**

```json
{
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 2
    }
  ],
  "pin": "500001",
  "couponCode": "TESTTWENTY"
}
```

**200:** Lines, discount, delivery, GST and total in paise, and a quoteVersion.

```json
{
  "ok": true,
  "quoteVersion": "q_3f9a…",
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 2,
      "unitPricePaise": 10500
    }
  ],
  "discountPaise": 2100,
  "shippingPaise": 1000,
  "taxPaise": 900,
  "grandTotalPaise": 19900
}
```

**Errors:** `invalid_fields` (400), `cross_site` (403), `invalid_pin` (400), `not_purchasable` (422), `pin_not_serviceable` (422)

### `POST /api/orders`

Place a website order and hold its stock.

**Who:** Public

**Headers:** `Idempotency-Key`: Required. The same key with the same body returns the same order; with a different body it is refused.

**Request:**

```json
{
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 2
    }
  ],
  "pin": "500001",
  "couponCode": "TESTTWENTY",
  "quoteVersion": "q_3f9a…",
  "contact": {
    "name": "Test Customer",
    "email": "buyer@example.test",
    "phone": "98765 43210"
  },
  "address": {
    "line1": "1 Test Street",
    "line2": "",
    "city": "Hyderabad",
    "state": "Telangana"
  }
}
```

**201:** The order and its order token (keep it to read and pay the order). A replay returns 200.

```json
{
  "ok": true,
  "status": 201,
  "replayed": false,
  "order": {
    "reference": "KF-TEST123",
    "grandTotalPaise": 19900
  },
  "orderToken": "…",
  "payment": {
    "key": "rzp_test_…",
    "providerOrderId": "order_TEST",
    "amountPaise": 19900,
    "currency": "INR"
  },
  "paymentError": null
}
```

**Errors:** `invalid_fields` (400), `cross_site` (403), `idempotency_key_required` (400), `idempotency_conflict` (409), `quote_changed` (409), `insufficient_stock` (409), `invalid_pin` (400), `not_purchasable` (422), `pin_not_serviceable` (422), `payments_unavailable` (503)

### `GET /api/orders/{reference}`

One website order, for the browser that placed it, a verified tracker or its signed-in owner.

**Who:** Order token (`x-order-token`) or the signed-in customer who placed it

**200:** Status, lines, totals, payment state, tracking. Unknown and forbidden look the same (404).

```json
{
  "ok": true,
  "order": {
    "reference": "KF-TEST123",
    "status": "paid",
    "grandTotalPaise": 19900
  }
}
```

**Errors:** `not_found` (404), `cross_site` (403)

### `POST /api/orders/{reference}/payment`

Pay or retry: checks the provider first and holds the stock again if needed.

**Who:** Order token (`x-order-token`) or the signed-in customer who placed it

**200:** Checkout details for the Razorpay window, or `payment: null` if already paid.

```json
{
  "ok": true,
  "order": {
    "reference": "KF-TEST123"
  },
  "payment": {
    "key": "rzp_test_…",
    "providerOrderId": "order_TEST",
    "amountPaise": 19900,
    "currency": "INR"
  }
}
```

**Errors:** `not_found` (404), `cross_site` (403), `not_payable` (409), `payment_processing` (409), `sold_out` (409), `coupon_unavailable` (409), `gateway_unavailable` (502), `payments_unavailable` (503)

### `POST /api/orders/{reference}/payment/confirm`

The checkout window reports a payment.

**Who:** Order token (`x-order-token`) or the signed-in customer who placed it

**Request:**

```json
{
  "providerOrderId": "order_TEST",
  "paymentId": "pay_TEST",
  "signature": "…"
}
```

**200:** The order; `processing` is true while the capture is still being confirmed.

```json
{
  "ok": true,
  "processing": false,
  "order": {
    "reference": "KF-TEST123",
    "status": "paid"
  }
}
```

**Errors:** `not_found` (404), `cross_site` (403), `invalid_fields` (400), `bad_signature` (400), `gateway_unavailable` (502)

### `POST /api/orders/{reference}/payment/check`

"Check payment status": ask the provider now.

**Who:** Order token (`x-order-token`) or the signed-in customer who placed it

**200:** The order after asking the provider.

```json
{
  "ok": true,
  "processing": false,
  "order": {
    "reference": "KF-TEST123",
    "status": "paid"
  }
}
```

**Errors:** `not_found` (404), `cross_site` (403), `gateway_unavailable` (502)

### `POST /api/orders/{reference}/test-payment`

Stands in for the Razorpay window in development.

**Who:** Development only, without Razorpay keys

**Request:**

```json
{
  "outcome": "captured"
}
```

`outcome`: captured or failed

**200:** What Checkout.js would return. 404 outside development or when Razorpay keys are set.

```json
{
  "ok": true,
  "providerOrderId": "order_TEST",
  "paymentId": "pay_TEST",
  "signature": "…"
}
```

**Errors:** `invalid_fields` (400), `not_found` (404), `not_started` (409), `unknown_order` (409)

### `POST /api/orders/track`

Ask for a tracking code by order number and checkout email (codes go by email only until an SMS provider is set up).

**Who:** Public

**Request:**

```json
{
  "reference": "KF-TEST123",
  "contact": "buyer@example.test"
}
```

**200:** Always the same reply, so it never reveals whether the details matched.

```json
{
  "ok": true,
  "challengeId": "8c1e…",
  "message": "If the details match an order, we have sent a code."
}
```

**Errors:** `invalid_fields` (400), `email_required` (400), `cross_site` (403), `too_many` (422)

### `POST /api/orders/track/verify`

Exchange the tracking code for a 24-hour order token.

**Who:** Public

**Request:**

```json
{
  "challengeId": "8c1e…",
  "code": "123456"
}
```

**200:** The order number and token for x-order-token.

```json
{
  "ok": true,
  "reference": "KF-TEST123",
  "orderToken": "…"
}
```

**Errors:** `invalid_fields` (400), `cross_site` (403), `verification_failed` (401)

### `POST /api/hooks/payments`

Razorpay webhook.

**Who:** Razorpay (signed with the webhook secret)

**Headers:** `X-Razorpay-Signature`: HMAC of the raw body with the webhook secret; `X-Razorpay-Event-Id`: Each event id is processed once

**Request:**

```json
{
  "event": "payment.captured",
  "payload": {
    "payment": {
      "entity": {
        "id": "pay_TEST",
        "order_id": "order_TEST",
        "amount": 19900,
        "currency": "INR",
        "status": "captured"
      }
    }
  }
}
```

**200:** `duplicate: true` when the event was already processed.

```json
{
  "ok": true,
  "duplicate": false,
  "outcome": "captured"
}
```

**Errors:** `invalid_fields` (400), `bad_signature` (400)

## Operations

### `GET /api/cron/tick`

Scheduler tick (same as POST).

**Who:** Scheduler (`Authorization: Bearer $CRON_SECRET`)

**200:** See POST.

```json
{
  "ok": true,
  "holds": 0,
  "jobs": 0
}
```

**Errors:** `unauthorised` (401)

### `POST /api/cron/tick`

Release ended stock holds and send queued messages; call every minute.

**Who:** Scheduler (`Authorization: Bearer $CRON_SECRET`)

**200:** How many holds were released and jobs run.

```json
{
  "ok": true,
  "holds": 1,
  "jobs": 2
}
```

**Errors:** `unauthorised` (401)

### `GET /api/health`

Service health for uptime checks and to confirm a deploy or rollback.

**Who:** Public

**Headers:** `Authorization`: Optional `Bearer $CRON_SECRET` for the detailed checks

**200:** status is ok, attention or down (503). With the scheduler secret: migrations, overdue and failed jobs, and the reconciliation backlog.

```json
{
  "release": "a1b2c3d4e5f6",
  "environment": "staging",
  "time": "2026-12-05T06:00:00.000Z",
  "status": "ok"
}
```

**Errors:** 

### `GET /api/openapi.json`

This specification as OpenAPI 3.1.

**Who:** Staff with `catalogue.view` (by default: super_admin, admin, store_manager, cashier, inventory, production, accountant, fulfilment, marketing, auditor)

**200:** The OpenAPI document.

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

## Account

### `POST /api/account/code`

Email a 6-digit sign-in code.

**Who:** Public

**Request:**

```json
{
  "email": "buyer@example.test"
}
```

**200:** Same reply whether or not the email has an account.

```json
{
  "ok": true,
  "challengeId": "5d2a…",
  "message": "We have sent a 6-digit code to your email. It expires in 10 minutes."
}
```

**Errors:** `invalid_fields` (400), `cross_site` (403), `too_many` (422)

### `POST /api/account/session`

Sign in with the code; sets the session cookie.

**Who:** Public

**Request:**

```json
{
  "challengeId": "5d2a…",
  "code": "123456"
}
```

**200:** Signed in.

```json
{
  "ok": true,
  "email": "buyer@example.test"
}
```

**Errors:** `invalid_fields` (400), `cross_site` (403), `verification_failed` (401)

### `DELETE /api/account/session`

Sign out.

**Who:** Public

**200:** Signed out; the cookie is cleared.

```json
{
  "ok": true
}
```

**Errors:** `cross_site` (403)

### `GET /api/account`

The customer's details, addresses, favourites and orders.

**Who:** Signed-in customer

**200:** The account.

```json
{
  "ok": true,
  "account": {
    "email": "buyer@example.test",
    "addresses": [],
    "favourites": [],
    "orders": []
  }
}
```

**Errors:** `signed_out` (401), `cross_site` (403)

### `POST /api/account/addresses`

Save an address.

**Who:** Signed-in customer

**Request:**

```json
{
  "label": "Home",
  "line1": "1 Test Street",
  "city": "Hyderabad",
  "state": "Telangana",
  "pin": "500001",
  "phone": "98765 43210"
}
```

**201:** The new address id.

```json
{
  "ok": true,
  "id": "3b0c…"
}
```

**Errors:** `signed_out` (401), `cross_site` (403), `invalid_fields` (400)

### `DELETE /api/account/addresses/{id}`

Delete an address.

**Who:** Signed-in customer

**200:** Deleted (or was not there).

```json
{
  "ok": true
}
```

**Errors:** `signed_out` (401), `cross_site` (403)

### `POST /api/account/favourites`

Add a favourite product.

**Who:** Signed-in customer

**Request:**

```json
{
  "slug": "palli-karam-podi"
}
```

**200:** Saved.

```json
{
  "ok": true
}
```

**Errors:** `signed_out` (401), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `DELETE /api/account/favourites`

Remove a favourite product.

**Who:** Signed-in customer

**Request:**

```json
{
  "slug": "palli-karam-podi"
}
```

**200:** Removed.

```json
{
  "ok": true
}
```

**Errors:** `signed_out` (401), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `GET /api/account/orders/{reference}/buy-again`

A past order's lines at today's price and stock.

**Who:** Signed-in customer

**200:** Lines to review before adding to the basket.

```json
{
  "ok": true,
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 2,
      "available": true,
      "sellingPricePaise": 12900
    }
  ]
}
```

**Errors:** `signed_out` (401), `cross_site` (403), `not_found` (404)

## Staff access

### `GET /api/staff/session`

Who is signed in.

**Who:** Staff with `catalogue.view` (by default: super_admin, admin, store_manager, cashier, inventory, production, accountant, fulfilment, marketing, auditor)

**200:** The signed-in staff member.

```json
{
  "staff": {
    "id": "…",
    "name": "Test Owner",
    "role": "owner"
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/staff/session`

Sign in, step 1: email and password.

**Who:** Public

**Request:**

```json
{
  "email": "owner@kf.test",
  "password": "TEST-only-password"
}
```

**200:** Sets a short-lived cookie; `next` says whether to enrol or enter an authenticator code.

```json
{
  "next": "mfa"
}
```

**Errors:** `invalid_fields` (400), `cross_site` (403), `invalid_credentials` (401), `locked` (423)

### `DELETE /api/staff/session`

Sign out.

**Who:** Public

**204:** Signed out.

**Errors:** `cross_site` (403)

### `POST /api/staff/mfa/enrol`

Start authenticator set-up (first sign-in).

**Who:** Staff, during sign-in

**200:** The secret to add to an authenticator app.

```json
{
  "secret": "JBSWY3DPEHPK3PXP",
  "otpauthUri": "otpauth://totp/Karthikeya%20Foods:owner%40kf.test?secret=…"
}
```

**Errors:** `session_expired` (401), `cross_site` (403), `already_enrolled` (409)

### `POST /api/staff/mfa/verify`

Sign in, step 2: the authenticator code.

**Who:** Staff, during sign-in

**Request:**

```json
{
  "code": "123456"
}
```

**200:** Signed in for 12 hours.

```json
{
  "staff": {
    "id": "…",
    "name": "Test Owner",
    "role": "owner"
  }
}
```

**Errors:** `session_expired` (401), `cross_site` (403), `invalid_fields` (400), `invalid_code` (401), `enrolment_required` (409), `locked` (423)

### `POST /api/staff/password`

Change password (required after a temporary one).

**Who:** Staff, during sign-in

**Request:**

```json
{
  "currentPassword": "TEST-temporary",
  "newPassword": "TEST-a-new-long-password"
}
```

**200:** Changed.

```json
{
  "ok": true
}
```

**Errors:** `session_expired` (401), `cross_site` (403), `invalid_fields` (400), `invalid_credentials` (401), `weak_password` (400)

### `GET /api/staff/team`

The team.

**Who:** Staff with `staff.manage` (by default: super_admin, admin)

**200:** Every staff account with role, assigned locations, MFA and lock state.

```json
{
  "staff": [
    {
      "id": "…",
      "name": "Test Owner",
      "email": "owner@kf.test",
      "roleKey": "super_admin",
      "locationIds": [],
      "disabled": false
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/staff/team`

Add an employee.

**Who:** Staff with `staff.manage` (by default: super_admin, admin)

Only a Super Admin grants Super Admin or Admin. Nobody grants a role that can do more than they can.

**Request:**

```json
{
  "email": "cashier@kf.test",
  "name": "Test Cashier",
  "role": "cashier",
  "phone": "9876543210",
  "locationIds": [
    "…"
  ]
}
```

**201:** The account and a temporary password, shown once.

```json
{
  "ok": true,
  "staff": {
    "id": "…",
    "roleKey": "cashier"
  },
  "temporaryPassword": "…"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_email` (409), `unknown_role` (400), `unknown_location` (400), `super_admin_required` (403), `permission_escalation` (403)

### `POST /api/staff/team/{id}`

Change role, assigned locations or phone; disable; or reset access.

**Who:** Staff with `staff.manage` (by default: super_admin, admin)

Keeps at least one active Super Admin. Only a Super Admin changes a Super Admin's or Admin's access.

**Request:**

```json
{
  "role": "store_manager",
  "locationIds": [
    "…"
  ],
  "disabled": false,
  "resetAccess": false
}
```

**200:** Updated; resetAccess returns a new temporary password and clears the authenticator.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `last_owner` (409), `self_change` (409), `unknown_role` (400), `unknown_location` (400), `super_admin_required` (403), `permission_escalation` (403)

### `GET /api/staff/roles`

Roles, their permissions and the permission catalogue.

**Who:** Staff with `staff.manage` (by default: super_admin, admin)

**200:** Each role with its permissions and member count, and whether you may edit it.

```json
{
  "roles": [
    {
      "key": "cashier",
      "name": "Billing Executive / Cashier",
      "locationScope": "assigned",
      "permissions": [
        "catalogue.view",
        "pos.bill"
      ],
      "members": 0,
      "editable": true
    }
  ],
  "permissions": [
    {
      "key": "pos.bill",
      "group": "Store billing",
      "label": "Create bills at an assigned counter"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/staff/roles`

Add a custom role.

**Who:** Staff with `roles.manage` (by default: super_admin, admin)

**Request:**

```json
{
  "key": "test_supervisor",
  "name": "TEST Supervisor",
  "locationScope": "assigned",
  "permissions": [
    "catalogue.view",
    "pos.bill"
  ]
}
```

**201:** The new role.

```json
{
  "ok": true,
  "role": {
    "key": "test_supervisor"
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_role` (409), `permission_escalation` (403)

### `POST /api/staff/roles/{key}`

Edit a role: permissions (the matrix), name, location access, or archive a custom role.

**Who:** Staff with `roles.manage` (by default: super_admin, admin)

The Super Admin role cannot be changed. Only a Super Admin edits the Admin role or the role they hold. Nobody grants or removes a permission they do not have. Audited with before and after.

**Request:**

```json
{
  "permissions": [
    "catalogue.view",
    "pos.bill",
    "pos.discount"
  ],
  "reason": "TEST: cashiers may give the counter discount"
}
```

**200:** The role as it is now.

```json
{
  "ok": true,
  "role": {
    "key": "cashier",
    "permissions": [
      "catalogue.view",
      "pos.bill",
      "pos.discount"
    ]
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `protected_role` (403), `super_admin_required` (403), `self_change` (409), `permission_escalation` (403), `default_role` (409), `role_in_use` (409)

## Stores and locations

### `GET /api/admin/locations`

Locations you may use, with billing counters and assigned staff.

**Who:** Staff with `locations.view` (by default: super_admin, admin, store_manager, inventory, production, accountant, auditor)

Roles with location access "assigned" only see the locations assigned to them.

**Query:** `all`: 1 to include closed locations

**200:** Locations.

```json
{
  "locations": [
    {
      "code": "TEST-STORE-1",
      "name": "TEST Store",
      "kind": "store",
      "active": true,
      "counters": [
        {
          "code": "C1",
          "name": "Counter 1",
          "active": true
        }
      ]
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/locations`

Add a location (warehouse, kitchen, store, online or wholesale).

**Who:** Staff with `locations.manage` (by default: super_admin, admin)

**Request:**

```json
{
  "code": "TEST-STORE-1",
  "name": "TEST Store",
  "kind": "store",
  "city": "Hyderabad",
  "state": "Telangana",
  "pin": "500001",
  "invoicePrefix": "TS1"
}
```

**201:** The location.

```json
{
  "ok": true,
  "location": {
    "code": "TEST-STORE-1"
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_code` (409)

### `POST /api/admin/locations/{code}`

Edit a location, or close it ({ active: false }).

**Who:** Staff with `locations.manage` (by default: super_admin, admin)

**Request:**

```json
{
  "phone": "9876543210",
  "active": true
}
```

**200:** The location as it is now.

```json
{
  "ok": true,
  "location": {
    "code": "TEST-STORE-1"
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_code` (409), `location_forbidden` (403)

### `POST /api/admin/locations/{code}/counters`

Add a billing counter to a store, or rename, pause or resume one.

**Who:** Staff with `locations.manage` (by default: super_admin, admin)

**Request:**

```json
{
  "code": "C1",
  "name": "Counter 1"
}
```

**200:** Saved.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_a_store` (409), `location_forbidden` (403)

### `GET /api/admin/stock`

Stock by pack at main stock (website) and each location you may see.

**Who:** Staff with `locations.view` (by default: super_admin, admin, store_manager, inventory, production, accountant, auditor)

Main stock is shown only to staff with access to every location. Sellable = released, in date, not held for online orders.

**200:** Places and packs.

```json
{
  "places": [
    {
      "code": "MAIN"
    },
    {
      "code": "TEST-STORE-1"
    }
  ],
  "packs": [
    {
      "sku": "KF-PALLI-100",
      "cells": [
        {
          "place": "MAIN",
          "onHand": 10,
          "sellable": 8,
          "low": false
        }
      ]
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/transfers`

Stock transfers touching your locations, newest first.

**Who:** Staff with `stock.transfer` (by default: super_admin, admin, store_manager, inventory)

**200:** Transfers with lines and the next steps you may take.

```json
{
  "transfers": [
    {
      "number": "TR-20261210-0A1B2C",
      "status": "in_transit",
      "from": {
        "code": "MAIN"
      },
      "to": {
        "code": "TEST-STORE-1"
      },
      "canReceive": true
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/transfers`

Request a stock transfer (main stock ↔ store, or store ↔ store).

**Who:** Staff with `stock.transfer` (by default: super_admin, admin, store_manager, inventory)

You must be assigned to one end. Main stock is written MAIN.

**Request:**

```json
{
  "from": "MAIN",
  "to": "TEST-STORE-1",
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 20
    }
  ],
  "note": "TEST weekend stock"
}
```

**201:** Requested.

```json
{
  "ok": true,
  "number": "TR-20261210-0A1B2C"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `unknown_location` (400), `not_found` (404), `location_forbidden` (403)

### `POST /api/admin/transfers/{number}/decision`

Approve or reject a requested transfer (the sending side decides).

**Who:** Staff with `stock.transfer_approve` (by default: super_admin, admin)

Nobody approves their own request except a Super Admin.

**Request:**

```json
{
  "approve": false,
  "reason": "TEST stock needed for online orders"
}
```

**200:** Decided.

```json
{
  "ok": true,
  "status": "approved"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `reason_required` (400), `location_forbidden` (403), `self_approval` (403)

### `POST /api/admin/transfers/{number}/dispatch`

Send an approved transfer: earliest-expiry released stock leaves the source.

**Who:** Staff with `stock.transfer` (by default: super_admin, admin, store_manager, inventory)

**200:** In transit.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404), `wrong_state` (409), `location_forbidden` (403), `not_enough_stock` (409)

### `POST /api/admin/transfers/{number}/receive`

Record what arrived; the rest of each line is short. Only good packs go on the shelf.

**Who:** Staff with `stock.transfer` (by default: super_admin, admin, store_manager, inventory)

**Request:**

```json
{
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "received": 19,
      "damaged": 1
    }
  ],
  "note": "TEST one jar cracked"
}
```

**200:** Received.

```json
{
  "ok": true,
  "short": 0,
  "damaged": 1
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `location_forbidden` (403)

### `POST /api/admin/transfers/{number}/cancel`

Cancel a transfer that has not left.

**Who:** Staff with `stock.transfer` (by default: super_admin, admin, store_manager, inventory)

**Request:**

```json
{
  "reason": "TEST no longer needed"
}
```

**200:** Cancelled.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `reason_required` (400), `location_forbidden` (403)

## Store billing

### `GET /api/pos/session`

Your open shift, the counters you may open, and held bills.

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**200:** Till state.

```json
{
  "shift": null,
  "counters": [
    {
      "code": "C1",
      "locationCode": "TEST-STORE-1"
    }
  ],
  "held": [],
  "canDiscount": true,
  "canManage": false
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/pos/shifts`

Open a shift at a counter in a store you are assigned to, counting the float.

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**Request:**

```json
{
  "counterId": "00000000-0000-0000-0000-000000000000",
  "openingCashPaise": 50000
}
```

**201:** Opened.

```json
{
  "ok": true,
  "shiftId": "00000000-0000-0000-0000-000000000000"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `location_forbidden` (403), `shift_open` (409)

### `POST /api/pos/shifts/close`

Close a shift with the counted cash; a note is required when it differs.

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

Closing another person's shift needs pos.manage at that store.

**Request:**

```json
{
  "countedCashPaise": 103000,
  "note": "TEST"
}
```

**200:** Closed.

```json
{
  "ok": true,
  "expectedCashPaise": 103000,
  "countedCashPaise": 103000,
  "differencePaise": 0
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `no_shift` (409), `held_bills` (409), `reason_required` (400)

### `POST /api/pos/cash`

Put cash in or take it out of the drawer (not a sale), with a reason.

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**Request:**

```json
{
  "kind": "pay_out",
  "amountPaise": 500,
  "reason": "TEST tea"
}
```

**200:** Recorded.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `no_shift` (409), `reason_required` (400)

### `GET /api/pos/catalogue`

Packs your store sells, with its sellable stock (search by name, SKU or barcode).

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**Query:** `q`: Name, SKU or barcode

**200:** Items at published selling prices. Never trade prices or costs.

```json
{
  "items": [
    {
      "sku": "KF-PALLI-100",
      "name": "Palli Karam Podi",
      "pricePaise": 12900,
      "inStock": 12
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `no_shift` (409)

### `POST /api/pos/bills`

Complete a sale: invoice number, stock and payments in one step, exactly once per client key.

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

Discounts need pos.discount; below a pack's minimum price, or credit sales, need pos.manage. UPI and card must be confirmed (or failed) first.

**Request:**

```json
{
  "clientKey": "till-1-0000000000000001",
  "cart": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 2
    }
  ],
  "payments": [
    {
      "method": "cash",
      "amountPaise": 25800,
      "tenderedPaise": 30000
    }
  ]
}
```

**201:** Completed (200 when the same client key is sent again).

```json
{
  "ok": true,
  "invoiceNumber": "TS1/2026-27/00001",
  "orderReference": "KF-TEST123",
  "totalPaise": 25800,
  "changePaise": 4200,
  "replayed": false
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `no_shift` (409), `not_purchasable` (422), `below_minimum_price` (403), `payment_pending` (409), `amount_mismatch` (409), `not_enough_stock` (409), `wrong_state` (409)

### `POST /api/pos/bills/hold`

Hold a cart to finish later (takes no stock).

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**Request:**

```json
{
  "cart": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 1
    }
  ],
  "label": "TEST customer"
}
```

**201:** Held.

```json
{
  "ok": true,
  "billId": "00000000-0000-0000-0000-000000000000"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `no_shift` (409), `not_purchasable` (422)

### `POST /api/pos/bills/{id}/void`

Void a held bill, with a reason.

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**Request:**

```json
{
  "reason": "TEST customer left"
}
```

**200:** Voided.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `location_forbidden` (403), `wrong_state` (409)

### `GET /api/pos/receipt`

Receipt details for a bill at your store (for 58/80 mm or A4 printing).

**Who:** Staff with `pos.bill` (by default: super_admin, admin, store_manager, cashier)

**Query:** `invoice`: Invoice number, e.g. TS1/2026-27/00001

**200:** The receipt.

```json
{
  "receipt": {
    "invoiceNumber": "TS1/2026-27/00001",
    "totalPaise": 25800,
    "lines": [],
    "payments": []
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `POST /api/pos/returns`

Take goods back against a completed bill and refund them.

**Who:** Staff with `pos.manage` (by default: super_admin, admin, store_manager)

You need an open shift at the bill's store. Never more than was sold; good packs go back on the shelf.

**Request:**

```json
{
  "invoiceNumber": "TS1/2026-27/00001",
  "lines": [
    {
      "sku": "KF-PALLI-100",
      "quantity": 1,
      "restock": true
    }
  ],
  "refundMethod": "cash",
  "reason": "TEST wrong flavour"
}
```

**201:** Refunded.

```json
{
  "ok": true,
  "number": "RT-TS1/2026-27/00001-1",
  "amountPaise": 12900
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `location_forbidden` (403), `no_shift` (409), `wrong_state` (409), `over_return` (409)

### `GET /api/pos/settlement`

A store's day: bills, takings by method, returns and each shift's cash count.

**Who:** Staff with `pos.manage` (by default: super_admin, admin, store_manager)

**Query:** `location`: Location code; `day`: YYYY-MM-DD (default today, India time)

**200:** Settlement.

```json
{
  "ok": true,
  "day": "2026-12-10",
  "bills": 4,
  "salesPaise": 63500,
  "byMethod": {
    "cash": 53500,
    "upi": 10000,
    "card": 0,
    "credit": 0
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404), `invalid_fields` (400), `location_forbidden` (403)

## Website and oversight

### `GET /api/admin/website`

The announcement bar, home-page banners and story line, as saved.

**Who:** Staff with `website.manage` (by default: super_admin, admin, marketing)

**200:** The content (empty until the owner adds some).

```json
{
  "content": {
    "announcement": {
      "text": null,
      "textTe": null,
      "href": null,
      "active": false
    },
    "banners": [],
    "storyText": null
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/website`

Replace the website content (audited with before and after).

**Who:** Staff with `website.manage` (by default: super_admin, admin, marketing)

Links and pictures must be a path on this site or https://. A picture needs a description. At most 6 banners. Publish only true, approved content.

**Request:**

```json
{
  "announcement": {
    "text": "TEST announcement",
    "href": "/shop",
    "active": true
  },
  "banners": [
    {
      "title": "TEST banner",
      "href": "/shop",
      "active": true
    }
  ],
  "storyText": null
}
```

**200:** The saved content.

```json
{
  "ok": true,
  "content": {}
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400)

### `GET /api/admin/audit`

Search the audit log, newest first, 50 a page.

**Who:** Staff with `audit.view` (by default: super_admin, admin, auditor)

**Query:** `q`: Text in the action, record or reason; `action`: Action prefix, e.g. price.; `entity`: Record type; `actor`: Staff name or email; `location`: Store code; `from`: YYYY-MM-DD (IST); `to`: YYYY-MM-DD (IST); `page`: Page number

**200:** A page of entries with who, what, where, before and after.

```json
{
  "page": 1,
  "pages": 1,
  "total": 1,
  "events": [
    {
      "id": 1,
      "action": "website.content_changed",
      "actorName": "TEST Owner"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/customers`

Customers with paid orders and spend, 50 a page.

**Who:** Staff with `customers.view` (by default: super_admin, admin, store_manager, accountant)

**Query:** `q`: Name, email or mobile; `page`: Page number

**200:** A page of customers (private contact details).

```json
{
  "page": 1,
  "pages": 1,
  "total": 1,
  "customers": [
    {
      "name": "TEST Asha",
      "paidOrders": 0,
      "spentPaise": 0
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/notifications`

The latest 100 messages sent to customers, addresses masked.

**Who:** Staff with `settings.manage` (by default: super_admin, admin)

**200:** Messages; summaries never hold one-time codes.

```json
{
  "notifications": [
    {
      "channel": "email",
      "destination": "te•••@example.test",
      "template": "order_confirmed"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/system`

Release, environment and the detailed health checks.

**Who:** Staff with `settings.manage` (by default: super_admin, admin)

**200:** As /api/health with the secret, for signed-in staff.

```json
{
  "release": "unversioned",
  "environment": "development",
  "status": "ok",
  "checks": {},
  "problems": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

## Production

### `GET /api/admin/materials`

Raw and packaging materials with usable and pending-QC stock.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

Lot costs only with costs.view.

**200:** Done.

```json
{
  "materials": [
    {
      "code": "TEST-NUT",
      "name": "TEST groundnut",
      "kind": "raw",
      "unit": "g",
      "usable": 5000,
      "pendingQc": 0,
      "low": false
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/materials`

Add a raw or packaging material.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

**Request:**

```json
{
  "code": "TEST-NUT",
  "name": "TEST groundnut",
  "kind": "raw",
  "unit": "g",
  "minStock": 1000
}
```

**201:** Done.

```json
{
  "ok": true,
  "code": "TEST-NUT"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_code` (409)

### `POST /api/admin/materials/{code}`

Edit a material, or { active: false }.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

**Request:**

```json
{
  "minStock": 2000
}
```

**200:** Done.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `POST /api/admin/material-lots`

Record material without a goods receipt (for example an opening count).

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

The lot waits for quality release before production can use it.

**Request:**

```json
{
  "materialCode": "TEST-NUT",
  "lotCode": "TEST-N1",
  "quantity": 5000,
  "costPaise": 60000,
  "bestBefore": "2027-03-01",
  "reason": "TEST opening count"
}
```

**201:** Done.

```json
{
  "ok": true,
  "lotCode": "TEST-N1"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `duplicate_lot` (409)

### `POST /api/admin/material-lots/{code}/decision`

Release or reject a material lot after quality checks.

**Who:** Staff with `production.approve` (by default: super_admin, admin)

Not by the person who received it (Super Admin excepted).

**Request:**

```json
{
  "release": true,
  "note": "TEST moisture ok"
}
```

**200:** Done.

```json
{
  "ok": true,
  "state": "released"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `wrong_state` (409), `self_approval` (403)

### `POST /api/admin/material-lots/{code}/stock`

Write off or correct a material lot, with a reason.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

**Request:**

```json
{
  "kind": "write_off",
  "quantity": 100,
  "reason": "TEST spilled"
}
```

**200:** Done.

```json
{
  "ok": true,
  "onHand": 4900
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `not_enough_stock` (409)

### `GET /api/admin/recipes`

Recipes and their status.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

Lines and method only with production.recipes (confidential).

**200:** Done.

```json
{
  "recipes": [
    {
      "slug": "test-podi",
      "version": 1,
      "status": "approved",
      "yieldGrams": 1000
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/recipes/{slug}`

Save a new draft recipe version (confidential).

**Who:** Staff with `production.recipes` (by default: super_admin, admin)

Quantities are entered by people; the system never invents them. The audit log records the change, not the quantities.

**Request:**

```json
{
  "yieldGrams": 1000,
  "lines": [
    {
      "materialCode": "TEST-NUT",
      "quantity": 1100
    }
  ],
  "method": "TEST method"
}
```

**201:** Done.

```json
{
  "ok": true,
  "version": 2
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `conflict` (409)

### `POST /api/admin/recipes/{slug}/approve`

Approve a draft recipe version; the previous approved version is retired.

**Who:** Staff with `production.approve` (by default: super_admin, admin)

Not the author (Super Admin excepted).

**Request:**

```json
{
  "version": 2
}
```

**200:** Done.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `self_approval` (403)

### `GET /api/admin/batches`

Production batches, newest first.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

Materials issued only with production.recipes; costs only with costs.view.

**200:** Done.

```json
{
  "batches": [
    {
      "number": "PB-20261210-0A1B",
      "sku": "KF-TEST-100",
      "status": "awaiting_qc",
      "plannedPacks": 20,
      "packsMade": 19
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/batches`

Plan a batch from the product's approved recipe.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

**Request:**

```json
{
  "sku": "KF-TEST-100",
  "plannedPacks": 20
}
```

**201:** Done.

```json
{
  "ok": true,
  "number": "PB-20261210-0A1B"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `no_recipe` (409)

### `GET /api/admin/batches/{number}/needs`

What a batch needs against usable stock.

**Who:** Staff with `production.recipes` (by default: super_admin, admin)

**200:** Done.

```json
{
  "needs": [
    {
      "materialCode": "TEST-NUT",
      "needed": 2200,
      "usable": 5000,
      "short": 0
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `POST /api/admin/batches/{number}/start`

Start a batch: issue materials from released, in-date lots, earliest expiry first, all or nothing.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

**200:** Done.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404), `wrong_state` (409), `no_recipe` (409), `not_enough_stock` (409)

### `POST /api/admin/batches/{number}/complete`

Record packs made; creates the finished lot, unreleased.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

Cost is marked incomplete when a material lot has no cost or labour/overhead is missing. It is never written to the product cost automatically.

**Request:**

```json
{
  "packsMade": 19,
  "lotCode": "TEST-PK-1",
  "bestBefore": "2027-06-30",
  "labourPaise": 50000,
  "overheadPaise": null
}
```

**200:** Done.

```json
{
  "ok": true,
  "lotCode": "TEST-PK-1",
  "costComplete": false,
  "unitCostPaise": null
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `duplicate_lot` (409)

### `POST /api/admin/batches/{number}/cancel`

Cancel a planned or running batch; issued materials go back.

**Who:** Staff with `production.manage` (by default: super_admin, admin, production)

**Request:**

```json
{
  "reason": "TEST"
}
```

**200:** Done.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `wrong_state` (409)

### `POST /api/admin/batches/{number}/decision`

Quality release or rejection of a finished batch (never automatic).

**Who:** Staff with `production.approve` (by default: super_admin, admin)

Not by the person who completed it (Super Admin excepted). Rejection writes the packs off.

**Request:**

```json
{
  "release": true,
  "note": "TEST taste and seal ok"
}
```

**200:** Done.

```json
{
  "ok": true,
  "status": "released"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `wrong_state` (409), `self_approval` (403)

## Purchasing

### `GET /api/admin/suppliers`

Suppliers with what is owed to each.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**200:** Done.

```json
{
  "suppliers": [
    {
      "code": "TEST-MILL",
      "name": "TEST Mill",
      "owedPaise": 26000
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/suppliers`

Add a supplier.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "code": "TEST-MILL",
  "name": "TEST Mill",
  "paymentTermsDays": 15
}
```

**201:** Done.

```json
{
  "ok": true,
  "code": "TEST-MILL"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_code` (409)

### `POST /api/admin/suppliers/{code}`

Edit a supplier, or { active: false }.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "phone": "9000000000"
}
```

**200:** Done.

```json
{
  "ok": true,
  "code": "TEST-MILL"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `GET /api/admin/suppliers/{code}/statement`

A supplier's statement: invoices, payments, debit notes, running balance and overdue invoices.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**200:** Done.

```json
{
  "balancePaise": 120000,
  "lines": [],
  "overdue": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `GET /api/admin/purchase-orders`

Purchase orders with lines, and the materials that can be ordered.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**200:** Done.

```json
{
  "orders": [
    {
      "number": "PO-20261210-0A1B",
      "status": "approved",
      "totalPaise": 126000
    }
  ],
  "materials": [
    {
      "code": "TEST-NUT"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/purchase-orders`

Draft a purchase order.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "supplierCode": "TEST-MILL",
  "lines": [
    {
      "materialCode": "TEST-NUT",
      "quantity": 10000,
      "linePaise": 120000,
      "gstBp": 500
    }
  ]
}
```

**201:** Done.

```json
{
  "ok": true,
  "number": "PO-20261210-0A1B"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `POST /api/admin/purchase-orders/{number}/decision`

Approve a draft purchase order, or cancel one before goods arrive.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "action": "approve"
}
```

**200:** Done.

```json
{
  "ok": true,
  "status": "approved"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `wrong_state` (409)

### `POST /api/admin/goods-receipts`

Receive goods (GRN), against an approved order or without one; each line becomes a lot awaiting quality.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

Against an order, a line's cost defaults to the order price for the quantity received.

**Request:**

```json
{
  "supplierCode": "TEST-MILL",
  "purchaseOrderNumber": "PO-20261210-0A1B",
  "lines": [
    {
      "materialCode": "TEST-NUT",
      "quantity": 4000,
      "lotCode": "TEST-N2",
      "bestBefore": "2027-05-01"
    }
  ]
}
```

**201:** Done.

```json
{
  "ok": true,
  "number": "GRN-20261210-0A1B",
  "lots": [
    "TEST-N2"
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `reason_required` (400), `duplicate_lot` (409)

### `POST /api/admin/supplier-invoices`

Record a supplier's invoice (once per supplier invoice number).

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "supplierCode": "TEST-MILL",
  "invoiceNumber": "TEST/INV/1",
  "invoiceDate": "2026-12-10",
  "taxablePaise": 120000,
  "taxPaise": 6000
}
```

**201:** Done.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_reference` (409)

### `POST /api/admin/supplier-payments`

Pay a supplier; also writes a supplier_payment row to the money ledger.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

The same reference and amount returns replayed: true and records nothing new.

**Request:**

```json
{
  "supplierCode": "TEST-MILL",
  "amountPaise": 100000,
  "paidOn": "2026-12-12",
  "method": "bank",
  "reference": "TESTUTR001"
}
```

**201:** Done.

```json
{
  "ok": true,
  "replayed": false
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_reference` (409)

### `POST /api/admin/supplier-returns`

Return goods to a supplier: out of the lot, with a debit note.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "lotCode": "TEST-N2",
  "quantity": 500,
  "amountPaise": 6000,
  "reason": "TEST damp sacks"
}
```

**201:** Done.

```json
{
  "ok": true,
  "reference": "debit:00000000-0000-0000-0000-000000000000"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `not_enough_stock` (409)

### `POST /api/admin/supplier-entries/reverse`

Reverse a supplier payment or debit note with an opposite entry.

**Who:** Staff with `purchases.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "reference": "supplier-pay:TEST-MILL:TESTUTR001",
  "reason": "TEST wrong amount"
}
```

**200:** Done.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `reason_required` (400), `not_found` (404), `not_reversible` (409), `already_reversed` (409)

## Retailers and wholesale

### `GET /api/admin/trade-accounts`

Retailers and distributors with what each owes.

**Who:** Staff with `wholesale.manage` (by default: super_admin, admin, accountant)

**200:** Done.

```json
{
  "accounts": [
    {
      "code": "TEST-SHOP",
      "kind": "retailer",
      "creditLimitPaise": 50000,
      "outstandingPaise": 21700
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/trade-accounts`

Add a retailer or distributor.

**Who:** Staff with `wholesale.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "code": "TEST-SHOP",
  "name": "TEST Shop",
  "kind": "retailer",
  "creditLimitPaise": 50000,
  "paymentTermsDays": 7
}
```

**201:** Done.

```json
{
  "ok": true,
  "code": "TEST-SHOP"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_code` (409)

### `POST /api/admin/trade-accounts/{code}`

Edit an account, its credit limit or terms, or { active: false }.

**Who:** Staff with `wholesale.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "creditLimitPaise": 100000
}
```

**200:** Done.

```json
{
  "ok": true,
  "code": "TEST-SHOP"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `GET /api/admin/trade-accounts/{code}/statement`

An account's statement: invoices, payments, running balance and overdue invoices.

**Who:** Staff with `wholesale.manage` (by default: super_admin, admin, accountant)

**200:** Done.

```json
{
  "balancePaise": 21700,
  "availableCreditPaise": 28300,
  "lines": [],
  "overdue": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `GET /api/admin/trade-prices`

Private trade price list (retailer and distributor rates).

**Who:** Staff with `wholesale.manage` (by default: super_admin, admin, accountant)

Never shown publicly.

**200:** Done.

```json
{
  "prices": [
    {
      "sku": "KF-TEST-100",
      "mrpPaise": 13900,
      "retailerPaise": 10425,
      "distributorPaise": 9500
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/trade-orders`

Invoice a trade order at the account's trade price, within its credit limit.

**Who:** Staff with `wholesale.manage` (by default: super_admin, admin, accountant)

Takes packs from main stock (earliest expiry first) and posts one credit invoice. Record payments with the finance collection step. The same reference returns the same invoice.

**Request:**

```json
{
  "accountCode": "TEST-SHOP",
  "clientReference": "TEST-PO-1",
  "lines": [
    {
      "sku": "KF-TEST-100",
      "quantity": 4
    }
  ]
}
```

**201:** Done.

```json
{
  "ok": true,
  "reference": "KF-TEST123",
  "totalPaise": 41700,
  "replayed": false
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `no_credit` (409), `not_purchasable` (422), `credit_limit` (409), `not_enough_stock` (409)

## Catalogue admin

### `GET /api/admin/catalogue`

Every product with live and draft state.

**Who:** Staff with `catalogue.view` (by default: super_admin, admin, store_manager, cashier, inventory, production, accountant, fulfilment, marketing, auditor)

Trade rates only for owner and finance.

**200:** Products, revisions and packs.

```json
{
  "products": [
    {
      "slug": "palli-karam-podi",
      "publishState": "published",
      "latestRevision": 3,
      "packs": [
        {
          "sku": "KF-PALLI-100",
          "livePrice": {
            "mrpPaise": 13900,
            "sellingPricePaise": 12900
          }
        }
      ]
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/catalogue/import`

Create draft packs from rows; dryRun previews.

**Who:** Staff with `catalogue.import` (by default: super_admin, admin, accountant)

Any rejected row stops the whole commit.

**Request:**

```json
{
  "dryRun": true,
  "rows": [
    {
      "slug": "test-podi",
      "name": "Test Podi",
      "category": "podi",
      "sku": "KF-TEST-100",
      "weightGrams": 100,
      "mrpPaise": 13900
    }
  ]
}
```

**200:** Each row's result with reasons. With any rejected row nothing is created.

```json
{
  "ok": true,
  "dryRun": true,
  "created": 0,
  "results": [
    {
      "row": 1,
      "ok": true
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `invalid_rows` (422)

### `GET /api/admin/catalogue/products/{slug}/preview`

A draft beside what is live, and what blocks publishing.

**Who:** Staff with `catalogue.view` (by default: super_admin, admin, store_manager, cashier, inventory, production, accountant, fulfilment, marketing, auditor)

**Query:** `revision`: Text revision to preview (default: latest)

**200:** Draft, live and blockers.

```json
{
  "ok": true,
  "live": {
    "revision": 2
  },
  "draft": {
    "revision": 3
  },
  "blockers": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `POST /api/admin/catalogue/products/{slug}/revisions`

Save product text as a draft.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

**Request:**

```json
{
  "baseRevision": 2,
  "content": {
    "description": "TEST description",
    "ingredients": "TEST ingredients",
    "storage": "TEST: store cool and dry"
  }
}
```

**201:** The new revision number.

```json
{
  "ok": true,
  "revision": 3
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `stale_revision` (409)

### `POST /api/admin/catalogue/products/{slug}/publish`

Publish a text revision.

**Who:** Staff with `catalogue.publish` (by default: super_admin, admin)

**Request:**

```json
{
  "revision": 3
}
```

**200:** Published; an immutable snapshot is recorded.

```json
{
  "ok": true,
  "revision": 3
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `no_revision` (409), `already_published` (409), `not_ready` (422)

### `POST /api/admin/catalogue/products/{slug}/rollback`

Restore the previously published text (or unpublish).

**Who:** Staff with `catalogue.publish` (by default: super_admin, admin)

**Request:**

```json
{
  "reason": "TEST: wrong photo caption"
}
```

**200:** Rolled back; returns the revision now live (null if none).

```json
{
  "ok": true,
  "revision": 2
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `nothing_published` (409)

### `POST /api/admin/catalogue/packs/{sku}/prices`

Save a price change as a draft.

**Who:** Staff with `catalogue.edit_prices` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "baseRevision": 1,
  "mrpPaise": 13900,
  "sellingPricePaise": 12900,
  "tradeRatePaise": 9900,
  "note": "TEST price"
}
```

`baseRevision`: null if the pack has no price yet

**201:** The new price revision.

```json
{
  "ok": true,
  "revision": 2
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `stale_revision` (409), `invalid_price` (422)

### `POST /api/admin/catalogue/packs/{sku}/prices/publish`

Publish a price revision.

**Who:** Staff with `catalogue.publish` (by default: super_admin, admin)

**Request:**

```json
{
  "revision": 2
}
```

**200:** Published.

```json
{
  "ok": true,
  "revision": 2
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `no_revision` (409), `already_published` (409), `invalid_price` (422)

### `POST /api/admin/catalogue/packs/{sku}/prices/rollback`

Restore the previously published price.

**Who:** Staff with `catalogue.publish` (by default: super_admin, admin)

**Request:**

```json
{
  "reason": "TEST: price published early"
}
```

**200:** Rolled back; returns the revision now live (null if none).

```json
{
  "ok": true,
  "revision": 2
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `nothing_published` (409)

### `POST /api/admin/catalogue/packs/{sku}/settings`

GST rate, HSN code and delivery rules for a pack.

**Who:** Staff with `catalogue.edit_prices` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "taxRateBasisPoints": 500,
  "hsnCode": "TEST-HSN",
  "deliveryRules": {
    "maxPerOrder": 6
  }
}
```

**200:** Saved.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `GET /api/admin/exports/prices`

CSV of live and draft prices, including trade rates.

**Who:** Staff with `catalogue.export_prices` (by default: super_admin, admin, accountant)

Every export is audited.

**200:** prices.csv

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/exports/catalogue`

CSV of every pack with its newest text and price.

**Who:** Staff with `catalogue.export_prices` (by default: super_admin, admin, accountant)

Retailer, distributor and minimum prices only with catalogue.view_private_prices; unit cost only with costs.view. Every export is audited.

**200:** catalogue.csv

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/catalogue/categories`

Every category, open and closed, with product counts.

**Who:** Staff with `catalogue.view` (by default: super_admin, admin, store_manager, cashier, inventory, production, accountant, fulfilment, marketing, auditor)

**200:** Categories.

```json
{
  "categories": [
    {
      "code": "podi",
      "slug": "podis",
      "name": "Podis",
      "parentCode": null,
      "active": true,
      "productCount": 10
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/catalogue/categories`

Add a category or subcategory.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

**Request:**

```json
{
  "code": "test_sweets",
  "slug": "test-sweets",
  "name": "TEST Sweets",
  "parentCode": null,
  "sortOrder": 50
}
```

**201:** Created.

```json
{
  "ok": true,
  "code": "test_sweets"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_code` (409)

### `POST /api/admin/catalogue/categories/{code}`

Change, move, reorder, close or reopen a category.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

**Request:**

```json
{
  "name": "TEST Sweets",
  "active": false
}
```

**200:** Saved.

```json
{
  "ok": true,
  "code": "test_sweets"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_code` (409), `has_subcategories` (409)

### `POST /api/admin/catalogue/products/{slug}/settings`

Category, featured, bestseller and where a product is sold.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

**Request:**

```json
{
  "categoryCode": "podi",
  "featured": true,
  "availableInStore": true
}
```

**200:** Saved; applies at once.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `POST /api/admin/catalogue/products/{slug}/duplicate`

Copy a product as a new draft with new SKUs.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

Copies the newest text and each pack's newest price as drafts. Barcodes, stock and costs are not copied.

**Request:**

```json
{
  "slug": "test-copy",
  "name": "TEST Copy",
  "skus": {
    "KF-TEST-100": "KF-TESTCOPY-100"
  }
}
```

**201:** Created as a draft.

```json
{
  "ok": true,
  "slug": "test-copy",
  "skus": [
    "KF-TESTCOPY-100"
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `no_revision` (409), `duplicate_sku` (409), `duplicate_code` (409)

### `POST /api/admin/catalogue/products/{slug}/packs`

Add a pack size (standard or custom).

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

**Request:**

```json
{
  "sku": "KF-TEST-250",
  "weightGrams": 250,
  "label": null,
  "barcode": "TEST0001"
}
```

**201:** Created as a draft with no price.

```json
{
  "ok": true,
  "sku": "KF-TEST-250"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_sku` (409)

### `POST /api/admin/catalogue/packs/{sku}/details`

Barcode, size label, availability, stock alert and archive state of a pack.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

Archiving also needs catalogue.publish.

**Request:**

```json
{
  "barcode": "TEST0001",
  "availableInStore": true,
  "minStockAlert": 10
}
```

**200:** Saved.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_sku` (409)

### `POST /api/admin/catalogue/bulk`

Apply one change to many products.

**Who:** Staff with `catalogue.edit_content` (by default: super_admin, admin, marketing)

Archiving also needs catalogue.publish.

**Request:**

```json
{
  "slugs": [
    "test-podi"
  ],
  "changes": {
    "featured": true
  }
}
```

**200:** Updated.

```json
{
  "ok": true,
  "updated": 1
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `GET /api/admin/settings`

Business settings, such as the default retailer margin.

**Who:** Staff with `catalogue.view_private_prices` (by default: super_admin, admin, accountant)

**200:** Settings.

```json
{
  "settings": {
    "retailer_margin_bp": {
      "label": "Default retailer margin on MRP",
      "min": 0,
      "max": 9000,
      "value": 2500
    }
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/settings`

Change a business setting.

**Who:** Staff with `settings.manage` (by default: super_admin, admin)

**Request:**

```json
{
  "key": "retailer_margin_bp",
  "value": 2500
}
```

**200:** Saved and audited.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400)

## Offers and delivery

### `GET /api/admin/coupons`

All offers.

**Who:** Staff with `offers.manage` (by default: super_admin, admin, marketing)

**200:** Offers by start date.

```json
{
  "coupons": [
    {
      "code": "TESTTWENTY",
      "kind": "flat",
      "value": 2100,
      "active": true
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/coupons`

Draft a dated offer.

**Who:** Staff with `offers.manage` (by default: super_admin, admin, marketing)

Marketing drafts stay inactive until the owner approves.

**Request:**

```json
{
  "code": "TESTTWENTY",
  "kind": "flat",
  "value": 2100,
  "skus": [
    "KF-PALLI-100"
  ],
  "minSubtotalPaise": 20000,
  "startsAt": "2026-12-01T00:00:00Z",
  "endsAt": "2026-12-31T00:00:00Z",
  "maxUses": 100,
  "budgetPaise": 200000,
  "channel": "website",
  "campaignId": "TEST-DIWALI"
}
```

**201:** Created.

```json
{
  "ok": true,
  "code": "TESTTWENTY"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_code` (409)

### `POST /api/admin/coupons/{code}`

Approve (owner) or switch an offer on or off.

**Who:** Staff with `offers.manage` (by default: super_admin, admin, marketing)

**Request:**

```json
{
  "approve": true
}
```

**200:** Updated.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `owner_required` (403), `already_approved` (409)

### `GET /api/admin/delivery/pins`

Serviceable PINs.

**Who:** Staff with `orders.view` (by default: super_admin, admin, store_manager, accountant, fulfilment, auditor)

**200:** PINs with fee and delivery days.

```json
{
  "pins": [
    {
      "pin": "500001",
      "feePaise": 4000,
      "etaDays": 3,
      "active": true
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/delivery/pins`

Add or change serviceable PINs.

**Who:** Staff with `delivery.manage` (by default: super_admin, admin)

**Request:**

```json
{
  "rows": [
    {
      "pin": "500001",
      "feePaise": 4000,
      "etaDays": 3,
      "active": true
    }
  ]
}
```

**200:** How many rows were saved.

```json
{
  "ok": true,
  "saved": 1
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `invalid_rows` (422)

## Inventory

### `GET /api/admin/lots`

All lots with state and counts.

**Who:** Staff with `inventory.manage` (by default: super_admin, admin, store_manager, inventory, fulfilment)

**200:** Lots.

```json
{
  "lots": [
    {
      "lotCode": "TEST-P1",
      "sku": "KF-PALLI-100",
      "state": "released",
      "bestBefore": "2027-06-30",
      "onHand": 10,
      "held": 2
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/lots`

Receive a packed lot (starts unreleased).

**Who:** Staff with `inventory.manage` (by default: super_admin, admin, store_manager, inventory, fulfilment)

**Request:**

```json
{
  "sku": "KF-PALLI-100",
  "lotCode": "TEST-P1",
  "packedOn": "2026-12-01",
  "bestBefore": "2027-06-30",
  "quantity": 10
}
```

**201:** Received.

```json
{
  "ok": true,
  "lotCode": "TEST-P1"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_lot` (409)

### `GET /api/admin/lots/{code}`

One lot with its movement ledger and the orders holding it.

**Who:** Staff with `inventory.manage` (by default: super_admin, admin, store_manager, inventory, fulfilment)

**200:** Lot, movements and holds.

```json
{
  "lot": {
    "lotCode": "TEST-P1"
  },
  "movements": [
    {
      "kind": "receive",
      "quantity": 10,
      "by": "Test Owner"
    }
  ],
  "holds": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `POST /api/admin/lots/{code}`

Release a lot for sale, or hold it.

**Who:** Staff with `inventory.manage` (by default: super_admin, admin, store_manager, inventory, fulfilment)

**Request:**

```json
{
  "state": "held",
  "reason": "TEST: seal check"
}
```

`state`: released or held; a hold needs a reason

**200:** Updated.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `lot_closed` (409), `lot_expired` (409)

### `POST /api/admin/lots/{code}/stock`

Write off or correct a lot's count.

**Who:** Staff with `inventory.manage` (by default: super_admin, admin, store_manager, inventory, fulfilment)

**Request:**

```json
{
  "kind": "write_off",
  "quantity": 1,
  "reason": "TEST: damaged pouch"
}
```

**200:** Recorded in the lot ledger; returns the new count.

```json
{
  "ok": true,
  "onHand": 9
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `held_for_orders` (409)

## Orders

### `GET /api/admin/orders`

Search orders and queue counts.

**Who:** Staff with `orders.view` (by default: super_admin, admin, store_manager, accountant, fulfilment, auditor)

**Query:** `q`: Order number, channel order id, customer, phone, email or PIN; `channel`: website, phone, whatsapp, retail or wholesale; `sku`: Pack SKU; `queue`: to_pack, review, awaiting_payment or dispatched

**200:** Matching orders and how many are in each queue.

```json
{
  "orders": [
    {
      "reference": "KF-TEST123",
      "channel": "website",
      "status": "paid",
      "grandTotalPaise": 19900
    }
  ],
  "counts": {
    "to_pack": 1,
    "review": 0,
    "awaiting_payment": 0,
    "dispatched": 0
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `GET /api/admin/orders/{reference}`

One order with lines, lots, refunds, packing plan and timeline.

**Who:** Staff with `orders.view` (by default: super_admin, admin, store_manager, accountant, fulfilment, auditor)

**200:** The order.

```json
{
  "order": {
    "reference": "KF-TEST123"
  },
  "lines": [],
  "packingPlan": [],
  "parcels": [],
  "timeline": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `POST /api/admin/orders/{reference}/pack`

Start packing.

**Who:** Staff with `fulfilment.dispatch` (by default: super_admin, admin, fulfilment)

**Request:**

```json
{}
```

**200:** Packing; returns the lots to pick, earliest best-before first.

```json
{
  "ok": true,
  "picks": [
    {
      "sku": "KF-PALLI-100",
      "lotCode": "TEST-P1",
      "bestBefore": "2027-02-28",
      "quantity": 2,
      "fromHold": true
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_paid` (409), `refunded` (409), `wrong_state` (409)

### `POST /api/admin/orders/{reference}/dispatch`

Dispatch from the planned lots.

**Who:** Staff with `fulfilment.dispatch` (by default: super_admin, admin, fulfilment)

Needs a carrier or tracking number. Courier and packing costs are only stored for owner and finance use.

**Request:**

```json
{
  "carrier": "TEST Couriers",
  "trackingNumber": "TEST123",
  "trackingUrl": "https://example.test/track/TEST123",
  "courierCostPaise": 2500,
  "packagingCostPaise": 500
}
```

**200:** Dispatched; the actual lots, packer and time are recorded and the customer is emailed.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_paid` (409), `refunded` (409), `wrong_state` (409), `not_enough_stock` (409)

### `POST /api/admin/orders/{reference}/delivered`

Mark a dispatched order delivered.

**Who:** Staff with `fulfilment.dispatch` (by default: super_admin, admin, fulfilment)

**Request:**

```json
{}
```

**200:** Delivered.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409)

### `POST /api/admin/orders/{reference}/returns`

Record a reviewed return.

**Who:** Staff with `fulfilment.dispatch` (by default: super_admin, admin, fulfilment)

**Request:**

```json
{
  "items": [
    {
      "lotCode": "TEST-P1",
      "quantity": 1,
      "decision": "restock"
    }
  ],
  "note": "TEST: unopened"
}
```

**200:** Restocked packs go back into their lot; discarded packs are written off.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_dispatched_by_us` (409), `wrong_lot` (422), `too_many` (422), `cannot_restock` (422)

### `POST /api/admin/orders/{reference}/review`

Keep an order whose payment arrived after the hold lapsed.

**Who:** Staff with `refunds.approve` (by default: super_admin, admin)

**Request:**

```json
{
  "note": "TEST: stock available, keeping"
}
```

**200:** Kept and queued for packing.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `cancelled` (409), `refunded` (409), `not_enough_stock` (409)

### `POST /api/admin/orders/{reference}/cancel`

Cancel an unpaid order.

**Who:** Staff with `orders.cancel` (by default: super_admin, admin)

**Request:**

```json
{
  "reason": "TEST: customer asked"
}
```

**200:** Cancelled; held stock is released.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `wrong_state` (409)

### `POST /api/admin/refunds`

Refund an online payment.

**Who:** Staff with `refunds.approve` (by default: super_admin, admin)

operationId makes the refund safe to retry: the same id and body return the same refund.

**Request:**

```json
{
  "reference": "KF-TEST123",
  "operationId": "op-TEST-1",
  "merchandisePaise": 9000,
  "taxPaise": 450,
  "shippingPaise": 0,
  "reason": "TEST: one pack damaged"
}
```

**201:** The refund (200 on replay). The customer is told by a retryable job.

```json
{
  "ok": true,
  "replayed": false,
  "refund": {
    "status": "pending",
    "amountPaise": 9450
  }
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_refundable` (409), `exceeds_balance` (422), `idempotency_conflict` (409), `gateway_unavailable` (502), `payments_unavailable` (503)

### `POST /api/admin/imports`

Import phone, WhatsApp, retail and wholesale sales.

**Who:** Staff with `orders.import` (by default: super_admin, admin, accountant, fulfilment)

Check with dryRun first. Each order commits on its own; a repeat of the same channel and channel order id is refused as a duplicate.

**Request:**

```json
{
  "dryRun": true,
  "rows": [
    {
      "channel": "retail",
      "externalOrderId": "TEST-TILL-1",
      "lineId": "1",
      "saleDate": "2026-12-05",
      "sku": "KF-HORSE-100",
      "quantity": 1,
      "unitPricePaise": 10500,
      "fulfilmentSource": "counter"
    }
  ]
}
```

`csv`: Instead of rows: the CSV text in the template's format

**200:** Per-order results with row-level reasons.

```json
{
  "ok": true,
  "dryRun": true,
  "orders": 1,
  "committed": 0,
  "rejectedRows": 0,
  "results": [
    {
      "row": 1,
      "ok": true,
      "channel": "retail",
      "externalOrderId": "TEST-TILL-1"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_enough_stock` (409)

### `GET /api/admin/imports/template`

CSV template for channel sales.

**Who:** Staff with `orders.import` (by default: super_admin, admin, accountant, fulfilment)

**200:** karthikeya-sales-import-template.csv with two TEST rows.

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

## Finance and reports

### `GET /api/admin/reports/{name}`

A report: sales, sku, cash, pnl (profit and loss) or growth.

**Who:** Staff with `reports.aggregate` (by default: super_admin, admin, store_manager, accountant, marketing, auditor)

cash, sku and pnl need reports.full. pnl counts income once (by the sales rules), takes expenses by category, and leaves collections and supplier payments out as cash movements; coverage.gaps lists missing costs. Marketing gets sales and growth only, with totals limited to net sales, paid orders and AOV, and no records. format=csv needs reports.full (owner, finance) and is audited.

**Query:** `from`: YYYY-MM-DD (IST), default first of this month; `to`: YYYY-MM-DD (IST), default today; `channel`: Sales channel; `sku`: Pack SKU; `campaign`: Campaign id; `format`: csv for the contributing records

**200:** filters, period, basis, freshness, coverage, values and the records behind them.

```json
{
  "name": "sales",
  "title": "Sales and contribution",
  "filters": {
    "from": "2026-12-05",
    "to": "2026-12-05",
    "channel": null,
    "sku": null,
    "campaign": null
  },
  "period": {
    "from": "2026-12-05",
    "to": "2026-12-05",
    "timeZone": "Asia/Kolkata"
  },
  "basis": "Website sales on capture; credit sales on invoice; refunds on refund date.",
  "freshness": {
    "generatedAt": "2026-12-05T12:00:00.000Z",
    "latestOrderAt": "2026-12-05T04:30:00.000Z",
    "latestLedgerAt": "2026-12-05T04:31:00.000Z",
    "latestPayoutDate": null
  },
  "coverage": {
    "costsComplete": true,
    "gaps": [],
    "missingFeeds": []
  },
  "values": {
    "total": {
      "netMerchandiseSalesPaise": 28000,
      "paidOrders": 2,
      "paidAovPaise": 14000,
      "grossMarginPaise": 16500,
      "contributionBeforeMarketingPaise": 14100
    }
  },
  "records": [
    {
      "date": "2026-12-05",
      "type": "sale",
      "order": "KF-TEST123",
      "sku": "KF-PALLI-100",
      "netSalesPaise": 18000
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `unknown_report` (404)

### `GET /api/admin/finance/costs`

Unit cost history per pack.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** Cost versions.

```json
{
  "costs": [
    {
      "sku": "KF-PALLI-100",
      "version": 1,
      "unitCostPaise": 4000,
      "effectiveFrom": "2026-12-01"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/finance/costs`

Set a unit cost from a date.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "sku": "KF-PALLI-100",
  "unitCostPaise": 4000,
  "effectiveFrom": "2026-12-01"
}
```

**201:** The new cost version. Orders keep the version in force when they were sold.

```json
{
  "ok": true,
  "version": 2
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404)

### `GET /api/admin/finance/invoices`

Trade invoices with money still owed.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** Open invoices.

```json
{
  "invoices": [
    {
      "reference": "KF-TESTW1",
      "invoicedPaise": 52500,
      "collectedPaise": 0,
      "outstandingPaise": 52500
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/orders/{reference}/collections`

Record money received against a credit invoice.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

Records cash only; the sale was counted when invoiced. The order is paid once nothing is outstanding.

**Request:**

```json
{
  "amountPaise": 52500,
  "effectiveDate": "2026-12-20",
  "receiptReference": "TEST-RCPT-1",
  "memo": "TEST cheque"
}
```

**200:** What is still outstanding.

```json
{
  "ok": true,
  "replayed": false,
  "outstandingPaise": 0
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `no_invoice` (409), `exceeds_balance` (422), `duplicate_reference` (409)

### `POST /api/admin/orders/{reference}/parcel-costs`

Courier and packing cost for the order's parcel.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "courierCostPaise": 2500,
  "packagingCostPaise": 500
}
```

**200:** Saved.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_dispatched` (409)

### `GET /api/admin/finance/payouts`

Payouts, and captures and refunds not yet paid out.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** Payouts and the unsettled gateway balance.

```json
{
  "payouts": [
    {
      "reference": "TEST-SETL-1",
      "effectiveDate": "2026-12-06",
      "amountPaise": 10050,
      "depositReference": null
    }
  ],
  "unsettled": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/finance/payouts`

Record a gateway settlement.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

Line amounts are positive; refunds and fees are taken off. The lines must add up to the amount. Replaying the same payout changes nothing.

**Request:**

```json
{
  "reference": "TEST-SETL-1",
  "effectiveDate": "2026-12-06",
  "amountPaise": 10050,
  "lines": [
    {
      "type": "capture",
      "providerId": "pay_TEST",
      "amountPaise": 19900
    },
    {
      "type": "refund",
      "providerId": "rfnd_TEST",
      "amountPaise": 9450
    },
    {
      "type": "fee",
      "providerId": "pay_TEST",
      "amountPaise": 400
    }
  ]
}
```

**201:** Recorded (200 on replay).

```json
{
  "ok": true,
  "replayed": false
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `invalid_lines` (422), `does_not_balance` (422), `not_found` (404), `duplicate_reference` (409)

### `GET /api/admin/finance/payouts/{reference}`

Drill down: deposit, payout, captures, refunds, fees and their orders.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** The payout and everything in it.

```json
{
  "payout": {
    "reference": "TEST-SETL-1",
    "amountPaise": 10050
  },
  "deposit": {
    "reference": "TEST-UTR-1",
    "amountPaise": 10050
  },
  "items": [
    {
      "kind": "capture",
      "amountPaise": 19900,
      "order": "KF-TEST123"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `not_found` (404)

### `GET /api/admin/finance/deposits`

Bank deposits and what they are matched to.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** Deposits.

```json
{
  "deposits": [
    {
      "reference": "TEST-UTR-1",
      "effectiveDate": "2026-12-07",
      "amountPaise": 10050,
      "payoutReference": null,
      "reversed": false
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/finance/deposits`

Record a bank deposit from the statement.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "reference": "TEST-UTR-1",
  "effectiveDate": "2026-12-07",
  "amountPaise": 10050,
  "memo": "TEST settlement credit"
}
```

**201:** Recorded (200 on replay).

```json
{
  "ok": true,
  "replayed": false
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_reference` (409)

### `POST /api/admin/finance/deposits/{reference}/match`

Match a deposit to a payout.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

Different amounts are refused with amount_mismatch and a discrepancy is opened (details.discrepancyId).

**Request:**

```json
{
  "payoutReference": "TEST-SETL-1"
}
```

**200:** Matched.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `already_matched` (409), `reversed` (409), `amount_mismatch` (409)

### `DELETE /api/admin/finance/deposits/{reference}/match`

Undo a wrong match.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "reason": "TEST: matched to the wrong payout"
}
```

**200:** Unmatched.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400)

### `GET /api/admin/finance/discrepancies`

Discrepancies, and who can be assigned.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** Discrepancies with names, and active owner and finance accounts.

```json
{
  "discrepancies": [
    {
      "id": "…",
      "subject": "bank:TEST-UTR-2",
      "differencePaise": -50,
      "status": "open",
      "assignedName": null
    }
  ],
  "people": [
    {
      "id": "…",
      "name": "Test Finance"
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/finance/discrepancies`

Open a discrepancy.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "subject": "payout:TEST-SETL-2",
  "differencePaise": -50,
  "description": "TEST: fee higher than the rate card"
}
```

**201:** Its id.

```json
{
  "ok": true,
  "id": "…"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400)

### `POST /api/admin/finance/discrepancies/{id}`

Assign or resolve a discrepancy.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**Request:**

```json
{
  "assignedTo": "<staff id>",
  "resolution": "TEST: gateway credited the difference"
}
```

**200:** Updated.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `resolved` (409)

### `GET /api/admin/finance/ledger`

The latest 200 ledger entries.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

**200:** Newest first, with order and staff names.

```json
{
  "entries": [
    {
      "kind": "capture",
      "reference": "capture:pay_TEST",
      "effectiveDate": "2026-12-05",
      "amountPaise": 19900,
      "order": "KF-TEST123",
      "by": null
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/admin/finance/ledger`

Correct a manual entry with a reversal.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

Collections, payouts, bank deposits, expenses and marketing spend. A payout with a matched deposit must be unmatched first.

**Request:**

```json
{
  "reference": "expense:TEST-EXP-1",
  "reason": "TEST: entered twice"
}
```

**200:** Reversed; the original row is kept.

```json
{
  "ok": true
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `reason_required` (400), `not_reversible` (409), `already_reversed` (409), `matched` (409)

### `POST /api/admin/finance/spend`

Record marketing spend or another expense.

**Who:** Staff with `marketing.spend` (by default: super_admin, admin, accountant, marketing)

Marketing records campaign spend only; expenses need owner or finance.

**Request:**

```json
{
  "campaignId": "TEST-DIWALI",
  "effectiveDate": "2026-12-05",
  "amountPaise": 50000,
  "reference": "TEST-ADS-1"
}
```

`kind`: "expense" for another expense; leave out for marketing spend, which needs campaignId; `reference`: Optional; one is made up if left out; `category`: Expenses: rent, salaries, utilities, transport, repairs, professional_fees, licences, bank_charges, office, software or other (other needs memo). Left out = other; `locationCode`: Expenses: the store it belongs to; left out = company-wide

**201:** The ledger reference.

```json
{
  "ok": true,
  "reference": "spend:…"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `duplicate_reference` (409)

### `GET /api/admin/finance/expenses`

Expenses in a period with totals by category and by store.

**Who:** Staff with `finance.manage` (by default: super_admin, admin, accountant)

Reversals appear as their own rows and net the totals. Store-scoped staff see only their stores' expenses.

**Query:** `from`: YYYY-MM-DD, default first of this month; `to`: YYYY-MM-DD, default today; `category`: One category; `location`: A store code

**200:** Categories, totals and rows.

```json
{
  "totalPaise": 1800000,
  "byCategory": {
    "rent": 1500000,
    "utilities": 300000
  },
  "byStore": {
    "TEST-STORE": 1500000,
    "COMPANY": 300000
  },
  "expenses": []
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400)

## Error codes

| Code | Status | Example message |
|---|---|---|
| `invalid_fields` | 400 | Check the highlighted fields. |
| `email_required` | 400 | We can only send tracking codes by email for now. Enter the email address you used at checkout. |
| `unknown_role` | 400 | Choose one of the current roles. |
| `unknown_location` | 400 | One of those locations does not exist. |
| `super_admin_required` | 403 | Only a Super Admin grants or removes Super Admin or Admin access. |
| `permission_escalation` | 403 | You cannot grant permissions you do not have. |
| `protected_role` | 403 | The Super Admin role always has every permission and cannot be changed. |
| `default_role` | 409 | Default roles cannot be archived. Remove their permissions instead. |
| `role_in_use` | 409 | Move everyone off this role before archiving it. |
| `duplicate_role` | 409 | A role with that key already exists. |
| `location_forbidden` | 403 | You are not assigned to that location. |
| `not_a_store` | 409 | Billing counters belong to retail stores. |
| `self_approval` | 403 | Someone else must approve this. |
| `shift_open` | 409 | This counter already has an open shift. |
| `no_shift` | 409 | Open a shift first. |
| `held_bills` | 409 | Finish or void the held bills first. |
| `payment_pending` | 409 | Confirm or fail the pending UPI or card payment first. |
| `below_minimum_price` | 403 | Going below the minimum price needs a store manager. |
| `over_return` | 409 | More than was sold (or not yet returned) on this bill. |
| `no_recipe` | 409 | This product has no approved recipe. |
| `no_credit` | 409 | This account has no credit limit set. |
| `credit_limit` | 409 | This would take the account over its credit limit. |
| `coupon_unavailable` | 409 | The offer code on this order has ended. Nothing has been charged. Please start a new basket. |
| `refunded` | 409 | This order has been fully refunded. Do not send it. |
| `cancelled` | 409 | This order was cancelled before it was paid. Refund the payment instead. |
| `reason_required` | 400 | Give a reason. |
| `invalid_pin` | 400 | Enter a 6-digit PIN code. |
| `idempotency_key_required` | 400 | Send an Idempotency-Key header. |
| `bad_signature` | 400 | The payment signature did not verify. |
| `weak_password` | 400 | Use at least 12 characters. |
| `signed_out` | 401 | Please sign in. |
| `verification_failed` | 401 | That code is wrong or has expired. |
| `invalid_code` | 401 | That code is not right. Try the latest one. |
| `invalid_credentials` | 401 | Email or password is wrong. |
| `mfa_required` | 401 | Enter the code from your authenticator app. |
| `session_expired` | 401 | Sign in again. |
| `unauthorized` | 401 | Sign in to continue. |
| `unauthorised` | 401 | Unauthorised. |
| `forbidden` | 403 | Your role cannot do this. |
| `duplicate_sku` | 409 | That SKU or barcode is already used. |
| `has_subcategories` | 409 | Close or move its subcategories first. |
| `owner_required` | 403 | Only the owner can do this. |
| `cross_site` | 403 | This request came from another site. |
| `password_change_required` | 403 | Choose a new password first. |
| `not_found` | 404 | We could not find that. |
| `unknown_report` | 404 | Reports: sales, sku, cash, growth. |
| `stale_revision` | 409 | Someone saved a newer draft. Reload and try again. |
| `already_published` | 409 | That revision is already live. |
| `no_revision` | 409 | There is no such revision. |
| `nothing_published` | 409 | Nothing has been published to roll back. |
| `already_approved` | 409 | That offer is already approved. |
| `duplicate_code` | 409 | That code is already in use (offer or location). |
| `duplicate_email` | 409 | Someone on the team already uses that email. |
| `duplicate_lot` | 409 | A lot with that code already exists. |
| `duplicate_reference` | 409 | That reference is already used for a different entry. |
| `held_for_orders` | 409 | Packs in this lot are held for orders. |
| `lot_closed` | 409 | This lot is closed. |
| `lot_expired` | 409 | This lot is past its best-before date. |
| `idempotency_conflict` | 409 | That key was already used for a different request. |
| `insufficient_stock` | 409 | Not enough stock for this basket. |
| `quote_changed` | 409 | Prices or delivery changed. Review the new total. |
| `not_payable` | 409 | This order cannot be paid now. |
| `payment_processing` | 409 | A payment is still being processed. |
| `sold_out` | 409 | Sold out while you were paying. |
| `not_refundable` | 409 | This order cannot be refunded. |
| `not_enough_stock` | 409 | Not enough released, in-date stock. |
| `not_paid` | 409 | The order is not paid. |
| `wrong_state` | 409 | The order is not at that step. |
| `not_dispatched_by_us` | 409 | This order was not dispatched by us. |
| `not_dispatched` | 409 | The order has no parcel yet. |
| `no_invoice` | 409 | This order has no credit invoice. |
| `already_matched` | 409 | That deposit or payout is already matched. |
| `amount_mismatch` | 409 | The deposit and payout differ; a discrepancy was opened. |
| `matched` | 409 | Unmatch the deposit before reversing the payout. |
| `reversed` | 409 | That entry has been reversed. |
| `already_reversed` | 409 | That entry is already reversed. |
| `not_reversible` | 409 | Only manual entries can be reversed. |
| `resolved` | 409 | That discrepancy is already resolved. |
| `conflict` | 409 | Something changed meanwhile. Reload and try again. |
| `already_enrolled` | 409 | An authenticator is already set up. |
| `enrolment_required` | 409 | Set up your authenticator first. |
| `last_owner` | 409 | The last owner cannot be removed. |
| `self_change` | 409 | You cannot change your own access. |
| `not_started` | 409 | Start the payment first. |
| `unknown_order` | 409 | The test gateway does not know this order. |
| `too_many` | 422 | That is more than is left. |
| `invalid_rows` | 422 | Some rows are not valid. |
| `invalid_lines` | 422 | Each line needs a type, a provider id and an amount. |
| `does_not_balance` | 422 | The lines do not add up to the amount paid out. |
| `exceeds_balance` | 422 | That is more than is outstanding. |
| `cannot_restock` | 422 | Only a released, in-date lot can take returns. |
| `wrong_lot` | 422 | That lot did not go out in this order. |
| `not_purchasable` | 422 | One of these packs cannot be bought online. |
| `pin_not_serviceable` | 422 | We do not deliver to this PIN yet. |
| `invalid_price` | 422 | Selling price cannot be above MRP. |
| `not_ready` | 422 | Add the missing details before publishing. |
| `locked` | 423 | Too many attempts. Try again in 15 minutes. |
| `gateway_unavailable` | 502 | We could not reach the payment provider. |
| `payments_unavailable` | 503 | Online payment is not available right now. |
