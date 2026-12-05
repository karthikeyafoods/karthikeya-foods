# Karthikeya Foods API

Generated from `src/lib/api-spec.ts` by `npm run docs:api`. Do not edit by hand. The machine-readable version is [openapi.json](openapi.json).

- Money is integer **paise** (₹1 = 100) and prices include GST. Dates are IST, `YYYY-MM-DD`.
- Errors look like `{ "error": { "code": "invalid_fields", "message": "…", "fields": { … } } }`. The code is stable; the message is for people.
- Browser writes must come from the site's own origin (`cross_site` otherwise).
- Staff calls use the cookie from staff sign-in (password, then authenticator code). Roles are checked on the server on every call.
- Response examples show the main fields; responses may carry more.
- Every example value is TEST data.

## Roles

| Permission | Roles |
|---|---|
| `catalogue.view` | owner, finance, fulfilment, marketing |
| `catalogue.view_private_prices` | owner, finance |
| `catalogue.export_prices` | owner, finance |
| `catalogue.edit_content` | owner, marketing |
| `catalogue.edit_prices` | owner, finance |
| `catalogue.import` | owner, finance |
| `catalogue.publish` | owner |
| `orders.view` | owner, finance, fulfilment |
| `orders.import` | owner, finance, fulfilment |
| `inventory.manage` | owner, fulfilment |
| `fulfilment.dispatch` | owner, fulfilment |
| `orders.cancel` | owner |
| `delivery.manage` | owner |
| `offers.manage` | owner, marketing |
| `refunds.approve` | owner |
| `finance.manage` | owner, finance |
| `marketing.spend` | owner, finance, marketing |
| `reports.full` | owner, finance |
| `reports.aggregate` | owner, finance, marketing |
| `staff.manage` | owner |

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

**Errors:** `not_found` (404), `cross_site` (403), `not_payable` (409), `payment_processing` (409), `sold_out` (409), `gateway_unavailable` (502), `payments_unavailable` (503)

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

Ask for a tracking code by order number and contact.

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

**Errors:** `invalid_fields` (400), `cross_site` (403), `too_many` (422)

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

**Who:** Staff: owner, finance, fulfilment, marketing (`catalogue.view`)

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

**Who:** Staff: owner, finance, fulfilment, marketing (`catalogue.view`)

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

**Who:** Staff: owner (`staff.manage`)

**200:** Every staff account with role, MFA and last sign-in.

```json
{
  "staff": [
    {
      "id": "…",
      "name": "Test Owner",
      "email": "owner@kf.test",
      "role": "owner",
      "disabled": false
    }
  ]
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

### `POST /api/staff/team`

Add a team member.

**Who:** Staff: owner (`staff.manage`)

**Request:**

```json
{
  "email": "packer@kf.test",
  "name": "Test Packer",
  "role": "fulfilment"
}
```

**201:** The account and a temporary password, shown once.

```json
{
  "ok": true,
  "staff": {
    "id": "…",
    "role": "fulfilment"
  },
  "temporaryPassword": "…"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_email` (409)

### `POST /api/staff/team/{id}`

Change role, disable, or reset access.

**Who:** Staff: owner (`staff.manage`)

**Request:**

```json
{
  "role": "finance",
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

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `last_owner` (409), `self_change` (409)

## Catalogue admin

### `GET /api/admin/catalogue`

Every product with live and draft state.

**Who:** Staff: owner, finance, fulfilment, marketing (`catalogue.view`)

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

**Who:** Staff: owner, finance (`catalogue.import`)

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

**Who:** Staff: owner, finance, fulfilment, marketing (`catalogue.view`)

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

**Who:** Staff: owner, marketing (`catalogue.edit_content`)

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

**Who:** Staff: owner (`catalogue.publish`)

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

**Who:** Staff: owner (`catalogue.publish`)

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

**Who:** Staff: owner, finance (`catalogue.edit_prices`)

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

**Who:** Staff: owner (`catalogue.publish`)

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

**Who:** Staff: owner (`catalogue.publish`)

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

**Who:** Staff: owner, finance (`catalogue.edit_prices`)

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

**Who:** Staff: owner, finance (`catalogue.export_prices`)

Every export is audited.

**200:** prices.csv

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

## Offers and delivery

### `GET /api/admin/coupons`

All offers.

**Who:** Staff: owner, marketing (`offers.manage`)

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

**Who:** Staff: owner, marketing (`offers.manage`)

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

**Who:** Staff: owner, marketing (`offers.manage`)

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

**Who:** Staff: owner, finance, fulfilment (`orders.view`)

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

**Who:** Staff: owner (`delivery.manage`)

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

**Who:** Staff: owner, fulfilment (`inventory.manage`)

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

**Who:** Staff: owner, fulfilment (`inventory.manage`)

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

**Who:** Staff: owner, fulfilment (`inventory.manage`)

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

**Who:** Staff: owner, fulfilment (`inventory.manage`)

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

**Who:** Staff: owner, fulfilment (`inventory.manage`)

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

**Who:** Staff: owner, finance, fulfilment (`orders.view`)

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

**Who:** Staff: owner, finance, fulfilment (`orders.view`)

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

**Who:** Staff: owner, fulfilment (`fulfilment.dispatch`)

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

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_paid` (409), `wrong_state` (409)

### `POST /api/admin/orders/{reference}/dispatch`

Dispatch from the planned lots.

**Who:** Staff: owner, fulfilment (`fulfilment.dispatch`)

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

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `not_paid` (409), `wrong_state` (409), `not_enough_stock` (409)

### `POST /api/admin/orders/{reference}/delivered`

Mark a dispatched order delivered.

**Who:** Staff: owner, fulfilment (`fulfilment.dispatch`)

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

**Who:** Staff: owner, fulfilment (`fulfilment.dispatch`)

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

**Who:** Staff: owner (`refunds.approve`)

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

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `not_found` (404), `wrong_state` (409), `not_enough_stock` (409)

### `POST /api/admin/orders/{reference}/cancel`

Cancel an unpaid order.

**Who:** Staff: owner (`orders.cancel`)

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

**Who:** Staff: owner (`refunds.approve`)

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

**Who:** Staff: owner, finance, fulfilment (`orders.import`)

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

**Who:** Staff: owner, finance, fulfilment (`orders.import`)

**200:** karthikeya-sales-import-template.csv with two TEST rows.

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403)

## Finance and reports

### `GET /api/admin/reports/{name}`

A report: sales, sku, cash or growth.

**Who:** Staff: owner, finance, marketing (`reports.aggregate`)

Marketing gets sales and growth only, with totals limited to net sales, paid orders and AOV, and no records. format=csv needs reports.full (owner, finance) and is audited.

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance (`finance.manage`)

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

**Who:** Staff: owner, finance, marketing (`marketing.spend`)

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

`kind`: "expense" for another expense; leave out for marketing spend, which needs campaignId; `reference`: Optional; one is made up if left out

**201:** The ledger reference.

```json
{
  "ok": true,
  "reference": "spend:…"
}
```

**Errors:** `unauthorized` (401), `session_expired` (401), `mfa_required` (401), `password_change_required` (403), `forbidden` (403), `cross_site` (403), `invalid_fields` (400), `duplicate_reference` (409)

## Error codes

| Code | Status | Example message |
|---|---|---|
| `invalid_fields` | 400 | Check the highlighted fields. |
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
| `duplicate_code` | 409 | An offer already uses that code. |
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
