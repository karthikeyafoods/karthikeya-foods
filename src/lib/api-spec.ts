/**
 * The API specification: every route, who may call it, an example request,
 * what comes back, and the errors it can return. `npm run docs:api` turns it
 * into docs/openapi.json and docs/api.md; a test keeps it in step with the
 * route files. Every example value is TEST DATA.
 */
import { PERMISSIONS, type Permission } from "./roles";

export type Access =
  | { kind: "public" }
  | { kind: "customer" }
  | { kind: "order" }
  | { kind: "staff"; permission: Permission }
  | { kind: "staff-session" }
  | { kind: "cron" }
  | { kind: "webhook" }
  | { kind: "development" };

export type Operation = {
  method: "GET" | "POST" | "DELETE";
  /** Path with {params}, e.g. /api/orders/{reference}. */
  path: string;
  tag: string;
  summary: string;
  access: Access;
  /** Role-specific behaviour beyond the access rule. */
  note?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: { example: unknown; fields?: Record<string, string> };
  success: { status: number; description: string; example?: unknown; csv?: boolean };
  /** Error codes beyond the ones every call of this access kind can return. */
  errors: string[];
};

/** Every error code the API returns, with its HTTP status and an example message. */
export const ERRORS: Record<string, { status: number; message: string }> = {
  invalid_fields: { status: 400, message: "Check the highlighted fields." },
  reason_required: { status: 400, message: "Give a reason." },
  invalid_pin: { status: 400, message: "Enter a 6-digit PIN code." },
  idempotency_key_required: { status: 400, message: "Send an Idempotency-Key header." },
  bad_signature: { status: 400, message: "The payment signature did not verify." },
  weak_password: { status: 400, message: "Use at least 12 characters." },
  signed_out: { status: 401, message: "Please sign in." },
  verification_failed: { status: 401, message: "That code is wrong or has expired." },
  invalid_code: { status: 401, message: "That code is not right. Try the latest one." },
  invalid_credentials: { status: 401, message: "Email or password is wrong." },
  mfa_required: { status: 401, message: "Enter the code from your authenticator app." },
  session_expired: { status: 401, message: "Sign in again." },
  unauthorized: { status: 401, message: "Sign in to continue." },
  unauthorised: { status: 401, message: "Unauthorised." },
  forbidden: { status: 403, message: "Your role cannot do this." },
  owner_required: { status: 403, message: "Only the owner can do this." },
  cross_site: { status: 403, message: "This request came from another site." },
  password_change_required: { status: 403, message: "Choose a new password first." },
  not_found: { status: 404, message: "We could not find that." },
  unknown_report: { status: 404, message: "Reports: sales, sku, cash, growth." },
  stale_revision: { status: 409, message: "Someone saved a newer draft. Reload and try again." },
  already_published: { status: 409, message: "That revision is already live." },
  no_revision: { status: 409, message: "There is no such revision." },
  nothing_published: { status: 409, message: "Nothing has been published to roll back." },
  already_approved: { status: 409, message: "That offer is already approved." },
  duplicate_code: { status: 409, message: "An offer already uses that code." },
  duplicate_email: { status: 409, message: "Someone on the team already uses that email." },
  duplicate_lot: { status: 409, message: "A lot with that code already exists." },
  duplicate_reference: { status: 409, message: "That reference is already used for a different entry." },
  held_for_orders: { status: 409, message: "Packs in this lot are held for orders." },
  lot_closed: { status: 409, message: "This lot is closed." },
  lot_expired: { status: 409, message: "This lot is past its best-before date." },
  idempotency_conflict: { status: 409, message: "That key was already used for a different request." },
  insufficient_stock: { status: 409, message: "Not enough stock for this basket." },
  quote_changed: { status: 409, message: "Prices or delivery changed. Review the new total." },
  not_payable: { status: 409, message: "This order cannot be paid now." },
  payment_processing: { status: 409, message: "A payment is still being processed." },
  sold_out: { status: 409, message: "Sold out while you were paying." },
  not_refundable: { status: 409, message: "This order cannot be refunded." },
  not_enough_stock: { status: 409, message: "Not enough released, in-date stock." },
  not_paid: { status: 409, message: "The order is not paid." },
  wrong_state: { status: 409, message: "The order is not at that step." },
  not_dispatched_by_us: { status: 409, message: "This order was not dispatched by us." },
  not_dispatched: { status: 409, message: "The order has no parcel yet." },
  no_invoice: { status: 409, message: "This order has no credit invoice." },
  already_matched: { status: 409, message: "That deposit or payout is already matched." },
  amount_mismatch: { status: 409, message: "The deposit and payout differ; a discrepancy was opened." },
  matched: { status: 409, message: "Unmatch the deposit before reversing the payout." },
  reversed: { status: 409, message: "That entry has been reversed." },
  already_reversed: { status: 409, message: "That entry is already reversed." },
  not_reversible: { status: 409, message: "Only manual entries can be reversed." },
  resolved: { status: 409, message: "That discrepancy is already resolved." },
  conflict: { status: 409, message: "Something changed meanwhile. Reload and try again." },
  already_enrolled: { status: 409, message: "An authenticator is already set up." },
  enrolment_required: { status: 409, message: "Set up your authenticator first." },
  last_owner: { status: 409, message: "The last owner cannot be removed." },
  self_change: { status: 409, message: "You cannot change your own access." },
  not_started: { status: 409, message: "Start the payment first." },
  unknown_order: { status: 409, message: "The test gateway does not know this order." },
  too_many: { status: 422, message: "That is more than is left." },
  invalid_rows: { status: 422, message: "Some rows are not valid." },
  invalid_lines: { status: 422, message: "Each line needs a type, a provider id and an amount." },
  does_not_balance: { status: 422, message: "The lines do not add up to the amount paid out." },
  exceeds_balance: { status: 422, message: "That is more than is outstanding." },
  cannot_restock: { status: 422, message: "Only a released, in-date lot can take returns." },
  wrong_lot: { status: 422, message: "That lot did not go out in this order." },
  not_purchasable: { status: 422, message: "One of these packs cannot be bought online." },
  pin_not_serviceable: { status: 422, message: "We do not deliver to this PIN yet." },
  invalid_price: { status: 422, message: "Selling price cannot be above MRP." },
  not_ready: { status: 422, message: "Add the missing details before publishing." },
  locked: { status: 423, message: "Too many attempts. Try again in 15 minutes." },
  gateway_unavailable: { status: 502, message: "We could not reach the payment provider." },
  payments_unavailable: { status: 503, message: "Online payment is not available right now." },
};

/** Errors any call with this access rule can return. */
export function accessErrors(access: Access, hasBody: boolean): string[] {
  const base = hasBody ? ["invalid_fields"] : [];
  switch (access.kind) {
    case "staff":
      return ["unauthorized", "session_expired", "mfa_required", "password_change_required", "forbidden", "cross_site", ...base];
    case "staff-session":
      return ["session_expired", "cross_site", ...base];
    case "customer":
      return ["signed_out", "cross_site", ...base];
    case "order":
      return ["not_found", "cross_site", ...base];
    case "cron":
      return ["unauthorised"];
    case "public":
      return base;
    default:
      return base;
  }
}

export function accessText(access: Access): string {
  switch (access.kind) {
    case "public":
      return "Public";
    case "customer":
      return "Signed-in customer";
    case "order":
      return "Order token (`x-order-token`) or the signed-in customer who placed it";
    case "staff":
      return `Staff: ${PERMISSIONS[access.permission].join(", ")} (\`${access.permission}\`)`;
    case "staff-session":
      return "Staff, during sign-in";
    case "cron":
      return "Scheduler (`Authorization: Bearer $CRON_SECRET`)";
    case "webhook":
      return "Razorpay (signed with the webhook secret)";
    case "development":
      return "Development only, without Razorpay keys";
  }
}

const staff = (permission: Permission): Access => ({ kind: "staff", permission });
const ok = { ok: true };

export const OPERATIONS: Operation[] = [
  // ------------------------------------------------------------ catalogue (public)
  {
    method: "GET",
    path: "/api/catalogue",
    tag: "Catalogue",
    summary: "Published products for the shop listing",
    access: { kind: "public" },
    query: { category: "podi or pickle", q: "Search, including aliases such as karam, pachadi, uragaya", sort: "featured, price-asc, price-desc or name" },
    success: {
      status: 200,
      description: "Published products only, with the filters as applied. Trade rates and costs are never included.",
      example: { categories: ["podi", "pickle"], filters: { category: "podi", q: null, sort: "featured" }, products: [{ slug: "palli-karam-podi", category: "podi", name: "Palli Karam Podi", revision: 3, fromPricePaise: 12900, variants: [{ sku: "KF-PALLI-100", mrpPaise: 13900, sellingPricePaise: 12900 }] }] },
    },
    errors: [],
  },
  {
    method: "GET",
    path: "/api/catalogue/{slug}",
    tag: "Catalogue",
    summary: "One published product (the URL pack QR codes use)",
    access: { kind: "public" },
    success: { status: 200, description: "The product. A draft answers 404 exactly like an unknown slug.", example: { product: { slug: "palli-karam-podi", name: "Palli Karam Podi" } } },
    errors: ["not_found"],
  },
  {
    method: "GET",
    path: "/api/delivery",
    tag: "Store",
    summary: "Can we deliver to this PIN, and for how much",
    access: { kind: "public" },
    query: { pin: "6-digit PIN code" },
    success: { status: 200, description: "`status` is serviceable or unserviceable; an invalid PIN answers 400 with `{ status: \"invalid\" }`.", example: { status: "serviceable", pin: "500001", feePaise: 4000, etaDays: 3 } },
    errors: [],
  },
  // ------------------------------------------------------------ checkout and orders
  {
    method: "POST",
    path: "/api/checkout/quote",
    tag: "Store",
    summary: "Price a basket on the server",
    access: { kind: "public" },
    note: "Rechecks price, stock and delivery each time. Send the returned quoteVersion when placing the order.",
    body: { example: { lines: [{ sku: "KF-PALLI-100", quantity: 2 }], pin: "500001", couponCode: "TESTTWENTY" } },
    success: { status: 200, description: "Lines, discount, delivery, GST and total in paise, and a quoteVersion.", example: { ok: true, quoteVersion: "q_3f9a…", lines: [{ sku: "KF-PALLI-100", quantity: 2, unitPricePaise: 10500 }], discountPaise: 2100, shippingPaise: 1000, taxPaise: 900, grandTotalPaise: 19900 } },
    errors: ["cross_site", "invalid_pin", "not_purchasable", "pin_not_serviceable"],
  },
  {
    method: "POST",
    path: "/api/orders",
    tag: "Store",
    summary: "Place a website order and hold its stock",
    access: { kind: "public" },
    headers: { "Idempotency-Key": "Required. The same key with the same body returns the same order; with a different body it is refused." },
    body: {
      example: {
        lines: [{ sku: "KF-PALLI-100", quantity: 2 }],
        pin: "500001",
        couponCode: "TESTTWENTY",
        quoteVersion: "q_3f9a…",
        contact: { name: "Test Customer", email: "buyer@example.test", phone: "98765 43210" },
        address: { line1: "1 Test Street", line2: "", city: "Hyderabad", state: "Telangana" },
      },
    },
    success: { status: 201, description: "The order and its order token (keep it to read and pay the order). A replay returns 200.", example: { ok: true, status: 201, replayed: false, order: { reference: "KF-TEST123", grandTotalPaise: 19900 }, orderToken: "…", payment: { key: "rzp_test_…", providerOrderId: "order_TEST", amountPaise: 19900, currency: "INR" }, paymentError: null } },
    errors: ["cross_site", "idempotency_key_required", "idempotency_conflict", "quote_changed", "insufficient_stock", "invalid_pin", "not_purchasable", "pin_not_serviceable", "payments_unavailable"],
  },
  {
    method: "GET",
    path: "/api/orders/{reference}",
    tag: "Store",
    summary: "One website order, for the browser that placed it, a verified tracker or its signed-in owner",
    access: { kind: "order" },
    success: { status: 200, description: "Status, lines, totals, payment state, tracking. Unknown and forbidden look the same (404).", example: { ok: true, order: { reference: "KF-TEST123", status: "paid", grandTotalPaise: 19900 } } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/orders/{reference}/payment",
    tag: "Store",
    summary: "Pay or retry: checks the provider first and holds the stock again if needed",
    access: { kind: "order" },
    success: { status: 200, description: "Checkout details for the Razorpay window, or `payment: null` if already paid.", example: { ok: true, order: { reference: "KF-TEST123" }, payment: { key: "rzp_test_…", providerOrderId: "order_TEST", amountPaise: 19900, currency: "INR" } } },
    errors: ["not_payable", "payment_processing", "sold_out", "gateway_unavailable", "payments_unavailable"],
  },
  {
    method: "POST",
    path: "/api/orders/{reference}/payment/confirm",
    tag: "Store",
    summary: "The checkout window reports a payment",
    access: { kind: "order" },
    body: { example: { providerOrderId: "order_TEST", paymentId: "pay_TEST", signature: "…" } },
    success: { status: 200, description: "The order; `processing` is true while the capture is still being confirmed.", example: { ok: true, processing: false, order: { reference: "KF-TEST123", status: "paid" } } },
    errors: ["bad_signature", "gateway_unavailable"],
  },
  {
    method: "POST",
    path: "/api/orders/{reference}/payment/check",
    tag: "Store",
    summary: "\"Check payment status\": ask the provider now",
    access: { kind: "order" },
    success: { status: 200, description: "The order after asking the provider.", example: { ok: true, processing: false, order: { reference: "KF-TEST123", status: "paid" } } },
    errors: ["gateway_unavailable"],
  },
  {
    method: "POST",
    path: "/api/orders/{reference}/test-payment",
    tag: "Store",
    summary: "Stands in for the Razorpay window in development",
    access: { kind: "development" },
    body: { example: { outcome: "captured" }, fields: { outcome: "captured or failed" } },
    success: { status: 200, description: "What Checkout.js would return. 404 outside development or when Razorpay keys are set.", example: { ok: true, providerOrderId: "order_TEST", paymentId: "pay_TEST", signature: "…" } },
    errors: ["not_found", "not_started", "unknown_order"],
  },
  {
    method: "POST",
    path: "/api/orders/track",
    tag: "Store",
    summary: "Ask for a tracking code by order number and contact",
    access: { kind: "public" },
    body: { example: { reference: "KF-TEST123", contact: "buyer@example.test" } },
    success: { status: 200, description: "Always the same reply, so it never reveals whether the details matched.", example: { ok: true, challengeId: "8c1e…", message: "If the details match an order, we have sent a code." } },
    errors: ["cross_site", "too_many"],
  },
  {
    method: "POST",
    path: "/api/orders/track/verify",
    tag: "Store",
    summary: "Exchange the tracking code for a 24-hour order token",
    access: { kind: "public" },
    body: { example: { challengeId: "8c1e…", code: "123456" } },
    success: { status: 200, description: "The order number and token for x-order-token.", example: { ok: true, reference: "KF-TEST123", orderToken: "…" } },
    errors: ["cross_site", "verification_failed"],
  },
  {
    method: "POST",
    path: "/api/hooks/payments",
    tag: "Store",
    summary: "Razorpay webhook",
    access: { kind: "webhook" },
    headers: { "X-Razorpay-Signature": "HMAC of the raw body with the webhook secret", "X-Razorpay-Event-Id": "Each event id is processed once" },
    body: { example: { event: "payment.captured", payload: { payment: { entity: { id: "pay_TEST", order_id: "order_TEST", amount: 19900, currency: "INR", status: "captured" } } } } },
    success: { status: 200, description: "`duplicate: true` when the event was already processed.", example: { ok: true, duplicate: false, outcome: "captured" } },
    errors: ["bad_signature", "invalid_fields"],
  },
  {
    method: "GET",
    path: "/api/cron/tick",
    tag: "Operations",
    summary: "Scheduler tick (same as POST)",
    access: { kind: "cron" },
    success: { status: 200, description: "See POST.", example: { ok: true, holds: 0, jobs: 0 } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/cron/tick",
    tag: "Operations",
    summary: "Release ended stock holds and send queued messages; call every minute",
    access: { kind: "cron" },
    success: { status: 200, description: "How many holds were released and jobs run.", example: { ok: true, holds: 1, jobs: 2 } },
    errors: [],
  },
  {
    method: "GET",
    path: "/api/health",
    tag: "Operations",
    summary: "Service health for uptime checks and to confirm a deploy or rollback",
    access: { kind: "public" },
    headers: { Authorization: "Optional `Bearer $CRON_SECRET` for the detailed checks" },
    success: {
      status: 200,
      description: "status is ok, attention or down (503). With the scheduler secret: migrations, overdue and failed jobs, and the reconciliation backlog.",
      example: { release: "a1b2c3d4e5f6", environment: "staging", time: "2026-12-05T06:00:00.000Z", status: "ok" },
    },
    errors: [],
  },
  {
    method: "GET",
    path: "/api/openapi.json",
    tag: "Operations",
    summary: "This specification as OpenAPI 3.1",
    access: staff("catalogue.view"),
    success: { status: 200, description: "The OpenAPI document." },
    errors: [],
  },
  // ------------------------------------------------------------ customer accounts
  {
    method: "POST",
    path: "/api/account/code",
    tag: "Account",
    summary: "Email a 6-digit sign-in code",
    access: { kind: "public" },
    body: { example: { email: "buyer@example.test" } },
    success: { status: 200, description: "Same reply whether or not the email has an account.", example: { ok: true, challengeId: "5d2a…", message: "We have sent a 6-digit code to your email. It expires in 10 minutes." } },
    errors: ["cross_site", "too_many"],
  },
  {
    method: "POST",
    path: "/api/account/session",
    tag: "Account",
    summary: "Sign in with the code; sets the session cookie",
    access: { kind: "public" },
    body: { example: { challengeId: "5d2a…", code: "123456" } },
    success: { status: 200, description: "Signed in.", example: { ok: true, email: "buyer@example.test" } },
    errors: ["cross_site", "verification_failed"],
  },
  {
    method: "DELETE",
    path: "/api/account/session",
    tag: "Account",
    summary: "Sign out",
    access: { kind: "public" },
    success: { status: 200, description: "Signed out; the cookie is cleared.", example: ok },
    errors: ["cross_site"],
  },
  {
    method: "GET",
    path: "/api/account",
    tag: "Account",
    summary: "The customer's details, addresses, favourites and orders",
    access: { kind: "customer" },
    success: { status: 200, description: "The account.", example: { ok: true, account: { email: "buyer@example.test", addresses: [], favourites: [], orders: [] } } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/account/addresses",
    tag: "Account",
    summary: "Save an address",
    access: { kind: "customer" },
    body: { example: { label: "Home", line1: "1 Test Street", city: "Hyderabad", state: "Telangana", pin: "500001", phone: "98765 43210" } },
    success: { status: 201, description: "The new address id.", example: { ok: true, id: "3b0c…" } },
    errors: [],
  },
  {
    method: "DELETE",
    path: "/api/account/addresses/{id}",
    tag: "Account",
    summary: "Delete an address",
    access: { kind: "customer" },
    success: { status: 200, description: "Deleted (or was not there).", example: ok },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/account/favourites",
    tag: "Account",
    summary: "Add a favourite product",
    access: { kind: "customer" },
    body: { example: { slug: "palli-karam-podi" } },
    success: { status: 200, description: "Saved.", example: ok },
    errors: ["not_found"],
  },
  {
    method: "DELETE",
    path: "/api/account/favourites",
    tag: "Account",
    summary: "Remove a favourite product",
    access: { kind: "customer" },
    body: { example: { slug: "palli-karam-podi" } },
    success: { status: 200, description: "Removed.", example: ok },
    errors: ["not_found"],
  },
  {
    method: "GET",
    path: "/api/account/orders/{reference}/buy-again",
    tag: "Account",
    summary: "A past order's lines at today's price and stock",
    access: { kind: "customer" },
    success: { status: 200, description: "Lines to review before adding to the basket.", example: { ok: true, lines: [{ sku: "KF-PALLI-100", quantity: 2, available: true, sellingPricePaise: 12900 }] } },
    errors: ["not_found"],
  },
  // ------------------------------------------------------------ staff sign-in
  {
    method: "GET",
    path: "/api/staff/session",
    tag: "Staff access",
    summary: "Who is signed in",
    access: staff("catalogue.view"),
    success: { status: 200, description: "The signed-in staff member.", example: { staff: { id: "…", name: "Test Owner", role: "owner" } } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/staff/session",
    tag: "Staff access",
    summary: "Sign in, step 1: email and password",
    access: { kind: "public" },
    body: { example: { email: "owner@kf.test", password: "TEST-only-password" } },
    success: { status: 200, description: "Sets a short-lived cookie; `next` says whether to enrol or enter an authenticator code.", example: { next: "mfa" } },
    errors: ["cross_site", "invalid_credentials", "locked"],
  },
  {
    method: "DELETE",
    path: "/api/staff/session",
    tag: "Staff access",
    summary: "Sign out",
    access: { kind: "public" },
    success: { status: 204, description: "Signed out." },
    errors: ["cross_site"],
  },
  {
    method: "POST",
    path: "/api/staff/mfa/enrol",
    tag: "Staff access",
    summary: "Start authenticator set-up (first sign-in)",
    access: { kind: "staff-session" },
    success: { status: 200, description: "The secret to add to an authenticator app.", example: { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/Karthikeya%20Foods:owner%40kf.test?secret=…" } },
    errors: ["already_enrolled"],
  },
  {
    method: "POST",
    path: "/api/staff/mfa/verify",
    tag: "Staff access",
    summary: "Sign in, step 2: the authenticator code",
    access: { kind: "staff-session" },
    body: { example: { code: "123456" } },
    success: { status: 200, description: "Signed in for 12 hours.", example: { staff: { id: "…", name: "Test Owner", role: "owner" } } },
    errors: ["invalid_code", "enrolment_required", "locked"],
  },
  {
    method: "POST",
    path: "/api/staff/password",
    tag: "Staff access",
    summary: "Change password (required after a temporary one)",
    access: { kind: "staff-session" },
    body: { example: { currentPassword: "TEST-temporary", newPassword: "TEST-a-new-long-password" } },
    success: { status: 200, description: "Changed.", example: ok },
    errors: ["invalid_credentials", "weak_password"],
  },
  {
    method: "GET",
    path: "/api/staff/team",
    tag: "Staff access",
    summary: "The team",
    access: staff("staff.manage"),
    success: { status: 200, description: "Every staff account with role, MFA and last sign-in.", example: { staff: [{ id: "…", name: "Test Owner", email: "owner@kf.test", role: "owner", disabled: false }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/staff/team",
    tag: "Staff access",
    summary: "Add a team member",
    access: staff("staff.manage"),
    body: { example: { email: "packer@kf.test", name: "Test Packer", role: "fulfilment" } },
    success: { status: 201, description: "The account and a temporary password, shown once.", example: { ok: true, staff: { id: "…", role: "fulfilment" }, temporaryPassword: "…" } },
    errors: ["duplicate_email"],
  },
  {
    method: "POST",
    path: "/api/staff/team/{id}",
    tag: "Staff access",
    summary: "Change role, disable, or reset access",
    access: staff("staff.manage"),
    body: { example: { role: "finance", disabled: false, resetAccess: false } },
    success: { status: 200, description: "Updated; resetAccess returns a new temporary password and clears the authenticator.", example: { ok: true } },
    errors: ["not_found", "last_owner", "self_change"],
  },
  // ------------------------------------------------------------ catalogue (staff)
  {
    method: "GET",
    path: "/api/admin/catalogue",
    tag: "Catalogue admin",
    summary: "Every product with live and draft state",
    access: staff("catalogue.view"),
    note: "Trade rates only for owner and finance.",
    success: { status: 200, description: "Products, revisions and packs.", example: { products: [{ slug: "palli-karam-podi", publishState: "published", latestRevision: 3, packs: [{ sku: "KF-PALLI-100", livePrice: { mrpPaise: 13900, sellingPricePaise: 12900 } }] }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/import",
    tag: "Catalogue admin",
    summary: "Create draft packs from rows; dryRun previews",
    access: staff("catalogue.import"),
    note: "Any rejected row stops the whole commit.",
    body: { example: { dryRun: true, rows: [{ slug: "test-podi", name: "Test Podi", category: "podi", sku: "KF-TEST-100", weightGrams: 100, mrpPaise: 13900 }] } },
    success: { status: 200, description: "Each row's result with reasons. With any rejected row nothing is created.", example: { ok: true, dryRun: true, created: 0, results: [{ row: 1, ok: true }] } },
    errors: ["invalid_rows"],
  },
  {
    method: "GET",
    path: "/api/admin/catalogue/products/{slug}/preview",
    tag: "Catalogue admin",
    summary: "A draft beside what is live, and what blocks publishing",
    access: staff("catalogue.view"),
    query: { revision: "Text revision to preview (default: latest)" },
    success: { status: 200, description: "Draft, live and blockers.", example: { ok: true, live: { revision: 2 }, draft: { revision: 3 }, blockers: [] } },
    errors: ["not_found"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/products/{slug}/revisions",
    tag: "Catalogue admin",
    summary: "Save product text as a draft",
    access: staff("catalogue.edit_content"),
    body: { example: { baseRevision: 2, content: { description: "TEST description", ingredients: "TEST ingredients", storage: "TEST: store cool and dry" } } },
    success: { status: 201, description: "The new revision number.", example: { ok: true, revision: 3 } },
    errors: ["not_found", "stale_revision"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/products/{slug}/publish",
    tag: "Catalogue admin",
    summary: "Publish a text revision",
    access: staff("catalogue.publish"),
    body: { example: { revision: 3 } },
    success: { status: 200, description: "Published; an immutable snapshot is recorded.", example: { ok: true, revision: 3 } },
    errors: ["not_found", "no_revision", "already_published", "not_ready"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/products/{slug}/rollback",
    tag: "Catalogue admin",
    summary: "Restore the previously published text (or unpublish)",
    access: staff("catalogue.publish"),
    body: { example: { reason: "TEST: wrong photo caption" } },
    success: { status: 200, description: "Rolled back; returns the revision now live (null if none).", example: { ok: true, revision: 2 } },
    errors: ["not_found", "reason_required", "nothing_published"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/packs/{sku}/prices",
    tag: "Catalogue admin",
    summary: "Save a price change as a draft",
    access: staff("catalogue.edit_prices"),
    body: { example: { baseRevision: 1, mrpPaise: 13900, sellingPricePaise: 12900, tradeRatePaise: 9900, note: "TEST price" }, fields: { baseRevision: "null if the pack has no price yet" } },
    success: { status: 201, description: "The new price revision.", example: { ok: true, revision: 2 } },
    errors: ["not_found", "stale_revision", "invalid_price"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/packs/{sku}/prices/publish",
    tag: "Catalogue admin",
    summary: "Publish a price revision",
    access: staff("catalogue.publish"),
    body: { example: { revision: 2 } },
    success: { status: 200, description: "Published.", example: { ok: true, revision: 2 } },
    errors: ["not_found", "no_revision", "already_published", "invalid_price"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/packs/{sku}/prices/rollback",
    tag: "Catalogue admin",
    summary: "Restore the previously published price",
    access: staff("catalogue.publish"),
    body: { example: { reason: "TEST: price published early" } },
    success: { status: 200, description: "Rolled back; returns the revision now live (null if none).", example: { ok: true, revision: 2 } },
    errors: ["not_found", "reason_required", "nothing_published"],
  },
  {
    method: "POST",
    path: "/api/admin/catalogue/packs/{sku}/settings",
    tag: "Catalogue admin",
    summary: "GST rate, HSN code and delivery rules for a pack",
    access: staff("catalogue.edit_prices"),
    body: { example: { taxRateBasisPoints: 500, hsnCode: "TEST-HSN", deliveryRules: { maxPerOrder: 6 } } },
    success: { status: 200, description: "Saved.", example: { ok: true } },
    errors: ["not_found"],
  },
  {
    method: "GET",
    path: "/api/admin/exports/prices",
    tag: "Catalogue admin",
    summary: "CSV of live and draft prices, including trade rates",
    access: staff("catalogue.export_prices"),
    note: "Every export is audited.",
    success: { status: 200, description: "prices.csv", csv: true },
    errors: [],
  },
  // ------------------------------------------------------------ offers and delivery
  {
    method: "GET",
    path: "/api/admin/coupons",
    tag: "Offers and delivery",
    summary: "All offers",
    access: staff("offers.manage"),
    success: { status: 200, description: "Offers by start date.", example: { coupons: [{ code: "TESTTWENTY", kind: "flat", value: 2100, active: true }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/coupons",
    tag: "Offers and delivery",
    summary: "Draft a dated offer",
    access: staff("offers.manage"),
    note: "Marketing drafts stay inactive until the owner approves.",
    body: { example: { code: "TESTTWENTY", kind: "flat", value: 2100, skus: ["KF-PALLI-100"], minSubtotalPaise: 20000, startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z", maxUses: 100, budgetPaise: 200000, channel: "website", campaignId: "TEST-DIWALI" } },
    success: { status: 201, description: "Created.", example: { ok: true, code: "TESTTWENTY" } },
    errors: ["duplicate_code"],
  },
  {
    method: "POST",
    path: "/api/admin/coupons/{code}",
    tag: "Offers and delivery",
    summary: "Approve (owner) or switch an offer on or off",
    access: staff("offers.manage"),
    body: { example: { approve: true } },
    success: { status: 200, description: "Updated.", example: { ok: true } },
    errors: ["not_found", "owner_required", "already_approved"],
  },
  {
    method: "GET",
    path: "/api/admin/delivery/pins",
    tag: "Offers and delivery",
    summary: "Serviceable PINs",
    access: staff("orders.view"),
    success: { status: 200, description: "PINs with fee and delivery days.", example: { pins: [{ pin: "500001", feePaise: 4000, etaDays: 3, active: true }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/delivery/pins",
    tag: "Offers and delivery",
    summary: "Add or change serviceable PINs",
    access: staff("delivery.manage"),
    body: { example: { rows: [{ pin: "500001", feePaise: 4000, etaDays: 3, active: true }] } },
    success: { status: 200, description: "How many rows were saved.", example: { ok: true, saved: 1 } },
    errors: ["invalid_rows"],
  },
  // ------------------------------------------------------------ inventory
  {
    method: "GET",
    path: "/api/admin/lots",
    tag: "Inventory",
    summary: "All lots with state and counts",
    access: staff("inventory.manage"),
    success: { status: 200, description: "Lots.", example: { lots: [{ lotCode: "TEST-P1", sku: "KF-PALLI-100", state: "released", bestBefore: "2027-06-30", onHand: 10, held: 2 }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/lots",
    tag: "Inventory",
    summary: "Receive a packed lot (starts unreleased)",
    access: staff("inventory.manage"),
    body: { example: { sku: "KF-PALLI-100", lotCode: "TEST-P1", packedOn: "2026-12-01", bestBefore: "2027-06-30", quantity: 10 } },
    success: { status: 201, description: "Received.", example: { ok: true, lotCode: "TEST-P1" } },
    errors: ["not_found", "duplicate_lot"],
  },
  {
    method: "GET",
    path: "/api/admin/lots/{code}",
    tag: "Inventory",
    summary: "One lot with its movement ledger and the orders holding it",
    access: staff("inventory.manage"),
    success: { status: 200, description: "Lot, movements and holds.", example: { lot: { lotCode: "TEST-P1" }, movements: [{ kind: "receive", quantity: 10, by: "Test Owner" }], holds: [] } },
    errors: ["not_found"],
  },
  {
    method: "POST",
    path: "/api/admin/lots/{code}",
    tag: "Inventory",
    summary: "Release a lot for sale, or hold it",
    access: staff("inventory.manage"),
    body: { example: { state: "held", reason: "TEST: seal check" }, fields: { state: "released or held; a hold needs a reason" } },
    success: { status: 200, description: "Updated.", example: { ok: true } },
    errors: ["not_found", "reason_required", "lot_closed", "lot_expired"],
  },
  {
    method: "POST",
    path: "/api/admin/lots/{code}/stock",
    tag: "Inventory",
    summary: "Write off or correct a lot's count",
    access: staff("inventory.manage"),
    body: { example: { kind: "write_off", quantity: 1, reason: "TEST: damaged pouch" } },
    success: { status: 200, description: "Recorded in the lot ledger; returns the new count.", example: { ok: true, onHand: 9 } },
    errors: ["not_found", "reason_required", "held_for_orders"],
  },
  // ------------------------------------------------------------ orders (staff)
  {
    method: "GET",
    path: "/api/admin/orders",
    tag: "Orders",
    summary: "Search orders and queue counts",
    access: staff("orders.view"),
    query: { q: "Order number, channel order id, customer, phone, email or PIN", channel: "website, phone, whatsapp, retail or wholesale", sku: "Pack SKU", queue: "to_pack, review, awaiting_payment or dispatched" },
    success: { status: 200, description: "Matching orders and how many are in each queue.", example: { orders: [{ reference: "KF-TEST123", channel: "website", status: "paid", grandTotalPaise: 19900 }], counts: { to_pack: 1, review: 0, awaiting_payment: 0, dispatched: 0 } } },
    errors: [],
  },
  {
    method: "GET",
    path: "/api/admin/orders/{reference}",
    tag: "Orders",
    summary: "One order with lines, lots, refunds, packing plan and timeline",
    access: staff("orders.view"),
    success: { status: 200, description: "The order.", example: { order: { reference: "KF-TEST123" }, lines: [], packingPlan: [], parcels: [], timeline: [] } },
    errors: ["not_found"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/pack",
    tag: "Orders",
    summary: "Start packing",
    access: staff("fulfilment.dispatch"),
    body: { example: {} },
    success: { status: 200, description: "Packing; returns the lots to pick, earliest best-before first.", example: { ok: true, picks: [{ sku: "KF-PALLI-100", lotCode: "TEST-P1", bestBefore: "2027-02-28", quantity: 2, fromHold: true }] } },
    errors: ["not_found", "not_paid", "wrong_state"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/dispatch",
    tag: "Orders",
    summary: "Dispatch from the planned lots",
    access: staff("fulfilment.dispatch"),
    note: "Needs a carrier or tracking number. Courier and packing costs are only stored for owner and finance use.",
    body: { example: { carrier: "TEST Couriers", trackingNumber: "TEST123", trackingUrl: "https://example.test/track/TEST123", courierCostPaise: 2500, packagingCostPaise: 500 } },
    success: { status: 200, description: "Dispatched; the actual lots, packer and time are recorded and the customer is emailed.", example: { ok: true } },
    errors: ["not_found", "not_paid", "wrong_state", "not_enough_stock"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/delivered",
    tag: "Orders",
    summary: "Mark a dispatched order delivered",
    access: staff("fulfilment.dispatch"),
    body: { example: {} },
    success: { status: 200, description: "Delivered.", example: { ok: true } },
    errors: ["not_found", "wrong_state"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/returns",
    tag: "Orders",
    summary: "Record a reviewed return",
    access: staff("fulfilment.dispatch"),
    body: { example: { items: [{ lotCode: "TEST-P1", quantity: 1, decision: "restock" }], note: "TEST: unopened" } },
    success: { status: 200, description: "Restocked packs go back into their lot; discarded packs are written off.", example: { ok: true } },
    errors: ["not_found", "not_dispatched_by_us", "wrong_lot", "too_many", "cannot_restock"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/review",
    tag: "Orders",
    summary: "Keep an order whose payment arrived after the hold lapsed",
    access: staff("refunds.approve"),
    body: { example: { note: "TEST: stock available, keeping" } },
    success: { status: 200, description: "Kept and queued for packing.", example: { ok: true } },
    errors: ["not_found", "wrong_state", "not_enough_stock"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/cancel",
    tag: "Orders",
    summary: "Cancel an unpaid order",
    access: staff("orders.cancel"),
    body: { example: { reason: "TEST: customer asked" } },
    success: { status: 200, description: "Cancelled; held stock is released.", example: { ok: true } },
    errors: ["not_found", "reason_required", "wrong_state"],
  },
  {
    method: "POST",
    path: "/api/admin/refunds",
    tag: "Orders",
    summary: "Refund an online payment",
    access: staff("refunds.approve"),
    note: "operationId makes the refund safe to retry: the same id and body return the same refund.",
    body: { example: { reference: "KF-TEST123", operationId: "op-TEST-1", merchandisePaise: 9000, taxPaise: 450, shippingPaise: 0, reason: "TEST: one pack damaged" } },
    success: { status: 201, description: "The refund (200 on replay). The customer is told by a retryable job.", example: { ok: true, replayed: false, refund: { status: "pending", amountPaise: 9450 } } },
    errors: ["not_found", "not_refundable", "exceeds_balance", "idempotency_conflict", "gateway_unavailable", "payments_unavailable"],
  },
  {
    method: "POST",
    path: "/api/admin/imports",
    tag: "Orders",
    summary: "Import phone, WhatsApp, retail and wholesale sales",
    access: staff("orders.import"),
    note: "Check with dryRun first. Each order commits on its own; a repeat of the same channel and channel order id is refused as a duplicate.",
    body: {
      example: {
        dryRun: true,
        rows: [{ channel: "retail", externalOrderId: "TEST-TILL-1", lineId: "1", saleDate: "2026-12-05", sku: "KF-HORSE-100", quantity: 1, unitPricePaise: 10500, fulfilmentSource: "counter" }],
      },
      fields: { csv: "Instead of rows: the CSV text in the template's format" },
    },
    success: { status: 200, description: "Per-order results with row-level reasons.", example: { ok: true, dryRun: true, orders: 1, committed: 0, rejectedRows: 0, results: [{ row: 1, ok: true, channel: "retail", externalOrderId: "TEST-TILL-1" }] } },
    errors: ["not_enough_stock"],
  },
  {
    method: "GET",
    path: "/api/admin/imports/template",
    tag: "Orders",
    summary: "CSV template for channel sales",
    access: staff("orders.import"),
    success: { status: 200, description: "karthikeya-sales-import-template.csv with two TEST rows.", csv: true },
    errors: [],
  },
  // ------------------------------------------------------------ finance
  {
    method: "GET",
    path: "/api/admin/reports/{name}",
    tag: "Finance and reports",
    summary: "A report: sales, sku, cash or growth",
    access: staff("reports.aggregate"),
    note: "Marketing gets sales and growth only, with totals limited to net sales, paid orders and AOV, and no records. format=csv needs reports.full (owner, finance) and is audited.",
    query: { from: "YYYY-MM-DD (IST), default first of this month", to: "YYYY-MM-DD (IST), default today", channel: "Sales channel", sku: "Pack SKU", campaign: "Campaign id", format: "csv for the contributing records" },
    success: {
      status: 200,
      description: "filters, period, basis, freshness, coverage, values and the records behind them.",
      example: {
        name: "sales",
        title: "Sales and contribution",
        filters: { from: "2026-12-05", to: "2026-12-05", channel: null, sku: null, campaign: null },
        period: { from: "2026-12-05", to: "2026-12-05", timeZone: "Asia/Kolkata" },
        basis: "Website sales on capture; credit sales on invoice; refunds on refund date.",
        freshness: { generatedAt: "2026-12-05T12:00:00.000Z", latestOrderAt: "2026-12-05T04:30:00.000Z", latestLedgerAt: "2026-12-05T04:31:00.000Z", latestPayoutDate: null },
        coverage: { costsComplete: true, gaps: [], missingFeeds: [] },
        values: { total: { netMerchandiseSalesPaise: 28000, paidOrders: 2, paidAovPaise: 14000, grossMarginPaise: 16500, contributionBeforeMarketingPaise: 14100 } },
        records: [{ date: "2026-12-05", type: "sale", order: "KF-TEST123", sku: "KF-PALLI-100", netSalesPaise: 18000 }],
      },
    },
    errors: ["unknown_report"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/costs",
    tag: "Finance and reports",
    summary: "Unit cost history per pack",
    access: staff("finance.manage"),
    success: { status: 200, description: "Cost versions.", example: { costs: [{ sku: "KF-PALLI-100", version: 1, unitCostPaise: 4000, effectiveFrom: "2026-12-01" }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/finance/costs",
    tag: "Finance and reports",
    summary: "Set a unit cost from a date",
    access: staff("finance.manage"),
    body: { example: { sku: "KF-PALLI-100", unitCostPaise: 4000, effectiveFrom: "2026-12-01" } },
    success: { status: 201, description: "The new cost version. Orders keep the version in force when they were sold.", example: { ok: true, version: 2 } },
    errors: ["not_found"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/invoices",
    tag: "Finance and reports",
    summary: "Trade invoices with money still owed",
    access: staff("finance.manage"),
    success: { status: 200, description: "Open invoices.", example: { invoices: [{ reference: "KF-TESTW1", invoicedPaise: 52500, collectedPaise: 0, outstandingPaise: 52500 }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/collections",
    tag: "Finance and reports",
    summary: "Record money received against a credit invoice",
    access: staff("finance.manage"),
    note: "Records cash only; the sale was counted when invoiced. The order is paid once nothing is outstanding.",
    body: { example: { amountPaise: 52500, effectiveDate: "2026-12-20", receiptReference: "TEST-RCPT-1", memo: "TEST cheque" } },
    success: { status: 200, description: "What is still outstanding.", example: { ok: true, replayed: false, outstandingPaise: 0 } },
    errors: ["not_found", "no_invoice", "exceeds_balance", "duplicate_reference"],
  },
  {
    method: "POST",
    path: "/api/admin/orders/{reference}/parcel-costs",
    tag: "Finance and reports",
    summary: "Courier and packing cost for the order's parcel",
    access: staff("finance.manage"),
    body: { example: { courierCostPaise: 2500, packagingCostPaise: 500 } },
    success: { status: 200, description: "Saved.", example: { ok: true } },
    errors: ["not_found", "not_dispatched"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/payouts",
    tag: "Finance and reports",
    summary: "Payouts, and captures and refunds not yet paid out",
    access: staff("finance.manage"),
    success: { status: 200, description: "Payouts and the unsettled gateway balance.", example: { payouts: [{ reference: "TEST-SETL-1", effectiveDate: "2026-12-06", amountPaise: 10050, depositReference: null }], unsettled: [] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/finance/payouts",
    tag: "Finance and reports",
    summary: "Record a gateway settlement",
    access: staff("finance.manage"),
    note: "Line amounts are positive; refunds and fees are taken off. The lines must add up to the amount. Replaying the same payout changes nothing.",
    body: {
      example: {
        reference: "TEST-SETL-1",
        effectiveDate: "2026-12-06",
        amountPaise: 10050,
        lines: [
          { type: "capture", providerId: "pay_TEST", amountPaise: 19900 },
          { type: "refund", providerId: "rfnd_TEST", amountPaise: 9450 },
          { type: "fee", providerId: "pay_TEST", amountPaise: 400 },
        ],
      },
    },
    success: { status: 201, description: "Recorded (200 on replay).", example: { ok: true, replayed: false } },
    errors: ["invalid_lines", "does_not_balance", "not_found", "duplicate_reference"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/payouts/{reference}",
    tag: "Finance and reports",
    summary: "Drill down: deposit, payout, captures, refunds, fees and their orders",
    access: staff("finance.manage"),
    success: { status: 200, description: "The payout and everything in it.", example: { payout: { reference: "TEST-SETL-1", amountPaise: 10050 }, deposit: { reference: "TEST-UTR-1", amountPaise: 10050 }, items: [{ kind: "capture", amountPaise: 19900, order: "KF-TEST123" }] } },
    errors: ["not_found"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/deposits",
    tag: "Finance and reports",
    summary: "Bank deposits and what they are matched to",
    access: staff("finance.manage"),
    success: { status: 200, description: "Deposits.", example: { deposits: [{ reference: "TEST-UTR-1", effectiveDate: "2026-12-07", amountPaise: 10050, payoutReference: null, reversed: false }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/finance/deposits",
    tag: "Finance and reports",
    summary: "Record a bank deposit from the statement",
    access: staff("finance.manage"),
    body: { example: { reference: "TEST-UTR-1", effectiveDate: "2026-12-07", amountPaise: 10050, memo: "TEST settlement credit" } },
    success: { status: 201, description: "Recorded (200 on replay).", example: { ok: true, replayed: false } },
    errors: ["duplicate_reference"],
  },
  {
    method: "POST",
    path: "/api/admin/finance/deposits/{reference}/match",
    tag: "Finance and reports",
    summary: "Match a deposit to a payout",
    access: staff("finance.manage"),
    note: "Different amounts are refused with amount_mismatch and a discrepancy is opened (details.discrepancyId).",
    body: { example: { payoutReference: "TEST-SETL-1" } },
    success: { status: 200, description: "Matched.", example: { ok: true } },
    errors: ["not_found", "already_matched", "reversed", "amount_mismatch"],
  },
  {
    method: "DELETE",
    path: "/api/admin/finance/deposits/{reference}/match",
    tag: "Finance and reports",
    summary: "Undo a wrong match",
    access: staff("finance.manage"),
    body: { example: { reason: "TEST: matched to the wrong payout" } },
    success: { status: 200, description: "Unmatched.", example: { ok: true } },
    errors: ["not_found", "reason_required"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/discrepancies",
    tag: "Finance and reports",
    summary: "Discrepancies, and who can be assigned",
    access: staff("finance.manage"),
    success: { status: 200, description: "Discrepancies with names, and active owner and finance accounts.", example: { discrepancies: [{ id: "…", subject: "bank:TEST-UTR-2", differencePaise: -50, status: "open", assignedName: null }], people: [{ id: "…", name: "Test Finance" }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/finance/discrepancies",
    tag: "Finance and reports",
    summary: "Open a discrepancy",
    access: staff("finance.manage"),
    body: { example: { subject: "payout:TEST-SETL-2", differencePaise: -50, description: "TEST: fee higher than the rate card" } },
    success: { status: 201, description: "Its id.", example: { ok: true, id: "…" } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/finance/discrepancies/{id}",
    tag: "Finance and reports",
    summary: "Assign or resolve a discrepancy",
    access: staff("finance.manage"),
    body: { example: { assignedTo: "<staff id>", resolution: "TEST: gateway credited the difference" } },
    success: { status: 200, description: "Updated.", example: { ok: true } },
    errors: ["not_found", "resolved"],
  },
  {
    method: "GET",
    path: "/api/admin/finance/ledger",
    tag: "Finance and reports",
    summary: "The latest 200 ledger entries",
    access: staff("finance.manage"),
    success: { status: 200, description: "Newest first, with order and staff names.", example: { entries: [{ kind: "capture", reference: "capture:pay_TEST", effectiveDate: "2026-12-05", amountPaise: 19900, order: "KF-TEST123", by: null }] } },
    errors: [],
  },
  {
    method: "POST",
    path: "/api/admin/finance/ledger",
    tag: "Finance and reports",
    summary: "Correct a manual entry with a reversal",
    access: staff("finance.manage"),
    note: "Collections, payouts, bank deposits, expenses and marketing spend. A payout with a matched deposit must be unmatched first.",
    body: { example: { reference: "expense:TEST-EXP-1", reason: "TEST: entered twice" } },
    success: { status: 200, description: "Reversed; the original row is kept.", example: { ok: true } },
    errors: ["not_found", "reason_required", "not_reversible", "already_reversed", "matched"],
  },
  {
    method: "POST",
    path: "/api/admin/finance/spend",
    tag: "Finance and reports",
    summary: "Record marketing spend or another expense",
    access: staff("marketing.spend"),
    note: "Marketing records campaign spend only; expenses need owner or finance.",
    body: { example: { campaignId: "TEST-DIWALI", effectiveDate: "2026-12-05", amountPaise: 50000, reference: "TEST-ADS-1" }, fields: { kind: "\"expense\" for another expense; leave out for marketing spend, which needs campaignId", reference: "Optional; one is made up if left out" } },
    success: { status: 201, description: "The ledger reference.", example: { ok: true, reference: "spend:…" } },
    errors: ["duplicate_reference"],
  },
];

// ------------------------------------------------------------------ outputs

const pathParams = (path: string) => [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);

function errorExample(code: string) {
  const known = ERRORS[code];
  return { error: { code, message: known?.message ?? code } };
}

/** OpenAPI 3.1 document. */
export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of OPERATIONS) {
    const codes = [...new Set([...accessErrors(op.access, Boolean(op.body)), ...op.errors])];
    const byStatus = new Map<number, string[]>();
    for (const code of codes) byStatus.set(ERRORS[code].status, [...(byStatus.get(ERRORS[code].status) ?? []), code]);
    const responses: Record<string, unknown> = {
      [op.success.status]: {
        description: op.success.description,
        ...(op.success.csv
          ? { content: { "text/csv": { schema: { type: "string" } } } }
          : op.success.example !== undefined
            ? { content: { "application/json": { example: op.success.example } } }
            : {}),
      },
    };
    for (const [status, list] of [...byStatus.entries()].sort((a, b) => a[0] - b[0])) {
      responses[status] = {
        description: list.join(", "),
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            examples: Object.fromEntries(list.map((code) => [code, { value: errorExample(code) }])),
          },
        },
      };
    }
    const parameters = [
      ...pathParams(op.path).map((name) => ({ name, in: "path", required: true, schema: { type: "string" } })),
      ...Object.entries(op.query ?? {}).map(([name, description]) => ({ name, in: "query", required: false, description, schema: { type: "string" } })),
      ...Object.entries(op.headers ?? {}).map(([name, description]) => ({ name, in: "header", required: /^Required/.test(description), description, schema: { type: "string" } })),
    ];
    const roles = op.access.kind === "staff" ? [...PERMISSIONS[op.access.permission]] : undefined;
    (paths[op.path] ??= {})[op.method.toLowerCase()] = {
      tags: [op.tag],
      summary: op.summary,
      description: [`**Who:** ${accessText(op.access)}`, op.note, op.body?.fields ? Object.entries(op.body.fields).map(([k, v]) => `\`${k}\`: ${v}`).join("; ") : undefined]
        .filter(Boolean)
        .join("\n\n"),
      "x-access": op.access.kind,
      ...(op.access.kind === "staff" ? { "x-permission": op.access.permission, "x-roles": roles } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(op.body ? { requestBody: { required: true, content: { "application/json": { example: op.body.example } } } } : {}),
      responses,
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Karthikeya Foods API",
      version: "1.0.0",
      description:
        "Website, store and staff app. Money is integer paise and prices include GST. Dates are IST (YYYY-MM-DD). " +
        "Errors are `{ error: { code, message, details?, fields? } }`. Browser writes must come from the site's own origin. " +
        "Staff calls use the staff session cookie from sign-in with MFA; roles are checked on the server. Every example value is TEST data.",
    },
    servers: [{ url: "https://staging.example.test", description: "Staging (replace with the real host)" }],
    components: {
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string", enum: Object.keys(ERRORS) },
                message: { type: "string" },
                details: {},
                fields: { type: "object", additionalProperties: { type: "string" } },
              },
            },
          },
        },
      },
    },
    paths,
  };
}

const json = (value: unknown) => "```json\n" + JSON.stringify(value, null, 2) + "\n```";

/** The same specification as readable Markdown. */
export function apiMarkdown(): string {
  const out: string[] = [
    "# Karthikeya Foods API",
    "",
    "Generated from `src/lib/api-spec.ts` by `npm run docs:api`. Do not edit by hand. The machine-readable version is [openapi.json](openapi.json).",
    "",
    "- Money is integer **paise** (₹1 = 100) and prices include GST. Dates are IST, `YYYY-MM-DD`.",
    "- Errors look like `{ \"error\": { \"code\": \"invalid_fields\", \"message\": \"…\", \"fields\": { … } } }`. The code is stable; the message is for people.",
    "- Browser writes must come from the site's own origin (`cross_site` otherwise).",
    "- Staff calls use the cookie from staff sign-in (password, then authenticator code). Roles are checked on the server on every call.",
    "- Response examples show the main fields; responses may carry more.",
    "- Every example value is TEST data.",
    "",
    "## Roles",
    "",
    "| Permission | Roles |",
    "|---|---|",
    ...Object.entries(PERMISSIONS).map(([permission, roles]) => `| \`${permission}\` | ${roles.join(", ")} |`),
    "",
  ];
  for (const tag of [...new Set(OPERATIONS.map((op) => op.tag))]) {
    out.push(`## ${tag}`, "");
    for (const op of OPERATIONS.filter((item) => item.tag === tag)) {
      const codes = [...new Set([...accessErrors(op.access, Boolean(op.body)), ...op.errors])];
      out.push(`### \`${op.method} ${op.path}\``, "", op.summary + ".", "", `**Who:** ${accessText(op.access)}`, "");
      if (op.note) out.push(op.note, "");
      if (op.headers) out.push("**Headers:** " + Object.entries(op.headers).map(([k, v]) => `\`${k}\`: ${v}`).join("; "), "");
      if (op.query) out.push("**Query:** " + Object.entries(op.query).map(([k, v]) => `\`${k}\`: ${v}`).join("; "), "");
      if (op.body) {
        out.push("**Request:**", "", json(op.body.example), "");
        if (op.body.fields) out.push(Object.entries(op.body.fields).map(([k, v]) => `\`${k}\`: ${v}`).join("; "), "");
      }
      out.push(`**${op.success.status}:** ${op.success.description}`, "");
      if (op.success.example !== undefined && !op.success.csv) out.push(json(op.success.example), "");
      out.push("**Errors:** " + codes.map((code) => `\`${code}\` (${ERRORS[code].status})`).join(", "), "");
    }
  }
  out.push("## Error codes", "", "| Code | Status | Example message |", "|---|---|---|");
  for (const [code, { status, message }] of Object.entries(ERRORS)) out.push(`| \`${code}\` | ${status} | ${message} |`);
  out.push("");
  return out.join("\n");
}
