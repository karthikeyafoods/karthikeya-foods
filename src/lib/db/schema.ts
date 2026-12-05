/**
 * One set of product, stock, order and financial records shared by the
 * public site, the customer store and the staff app (sign-off: Shared services).
 *
 * Money is always integer paise. Private fields (trade rates, costs, formulas,
 * customer contacts) live in columns that public queries never select.
 */
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true });

// ---------------------------------------------------------------- staff & audit

export const staffRole = pgEnum("staff_role", ["owner", "finance", "fulfilment", "marketing"]);

export const staffUsers = pgTable("staff_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: staffRole("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** AES-GCM encrypted base32 TOTP secret. Null until enrolment starts. */
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabledAt: ts("totp_enabled_at"),
  /** Last accepted TOTP time step, so a code cannot be replayed. */
  totpLastStep: integer("totp_last_step"),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: ts("locked_until"),
  disabledAt: ts("disabled_at"),
  /** Set for a temporary password: the staff member must choose their own before anything else. */
  passwordResetRequired: boolean("password_reset_required").notNull().default(false),
  createdAt: createdAt(),
});

export const staffSessions = pgTable(
  "staff_sessions",
  {
    /** SHA-256 of the cookie token; the token itself is never stored. */
    tokenHash: text("token_hash").primaryKey(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffUsers.id),
    mfaVerified: boolean("mfa_verified").notNull().default(false),
    createdAt: createdAt(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    userAgent: text("user_agent"),
  },
  (t) => [index("staff_sessions_staff_idx").on(t.staffId)],
);

/** Append-only. Sensitive edits, exports, sign-ins and corrections. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: createdAt(),
    actorStaffId: uuid("actor_staff_id").references(() => staffUsers.id),
    actorRole: staffRole("actor_role"),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    reason: text("reason"),
    before: jsonb("before"),
    after: jsonb("after"),
    reversalOf: integer("reversal_of"),
  },
  (t) => [index("audit_entity_idx").on(t.entityType, t.entityId), index("audit_at_idx").on(t.at)],
);

// ---------------------------------------------------------------- catalogue

export const category = pgEnum("category", ["podi", "pickle"]);
export const publishState = pgEnum("publish_state", ["draft", "published", "archived"]);

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  category: category("category").notNull(),
  publishState: publishState("publish_state").notNull().default("draft"),
  /** Revision currently shown to customers. Null until first publication. */
  publishedRevision: integer("published_revision"),
  createdAt: createdAt(),
});

/** Immutable snapshots of approved product text. Edits create a new row. */
export const productRevisions = pgTable(
  "product_revisions",
  {
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    revision: integer("revision").notNull(),
    name: text("name").notNull(),
    aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
    description: text("description"),
    ingredients: text("ingredients"),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    storage: text("storage"),
    /** Approved bilingual pack text, kept verbatim. */
    packText: jsonb("pack_text"),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    approvedBy: uuid("approved_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.revision] })],
);

export const variants = pgTable(
  "variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    sku: text("sku").notNull().unique(),
    weightGrams: integer("weight_grams"),
    publishState: publishState("publish_state").notNull().default("draft"),
    /** Price revision currently in force. Null while the price is pending. */
    publishedPriceRevision: integer("published_price_revision"),
    taxRateBasisPoints: integer("tax_rate_bp"),
    hsnCode: text("hsn_code"),
    deliveryRules: jsonb("delivery_rules"),
    plannedPacks: integer("planned_packs"),
    createdAt: createdAt(),
  },
  (t) => [index("variants_product_idx").on(t.productId)],
);

/**
 * Price history. A change is a new draft row; the owner publishes it.
 * Existing order lines keep their own snapshot, so rollback never rewrites them.
 */
export const priceRevisions = pgTable(
  "price_revisions",
  {
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    revision: integer("revision").notNull(),
    mrpPaise: integer("mrp_paise"),
    sellingPricePaise: integer("selling_price_paise"),
    /** PRIVATE: shopkeeper supply rate. Owner and finance only. */
    tradeRatePaise: integer("trade_rate_paise"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    publishedBy: uuid("published_by").references(() => staffUsers.id),
    publishedAt: ts("published_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.variantId, t.revision] }),
    check("price_nonnegative", sql`coalesce(${t.mrpPaise}, 0) >= 0 and coalesce(${t.sellingPricePaise}, 0) >= 0 and coalesce(${t.tradeRatePaise}, 0) >= 0`),
    check(
      "selling_within_mrp",
      sql`${t.sellingPricePaise} is null or (${t.mrpPaise} is not null and ${t.sellingPricePaise} <= ${t.mrpPaise})`,
    ),
  ],
);

export const publicationTarget = pgEnum("publication_target", ["product", "price"]);

/**
 * Publication history for product text and prices. The newest row that has
 * not been rolled back is the one in force; rolling back marks it and the
 * next older row takes over (or nothing, which means unpublished / price pending).
 */
export const publications = pgTable(
  "publications",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    target: publicationTarget("target").notNull(),
    /** products.id or variants.id */
    entityId: uuid("entity_id").notNull(),
    revision: integer("revision").notNull(),
    publishedBy: uuid("published_by")
      .notNull()
      .references(() => staffUsers.id),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
    rolledBackAt: ts("rolled_back_at"),
    rolledBackBy: uuid("rolled_back_by").references(() => staffUsers.id),
    rollbackReason: text("rollback_reason"),
  },
  (t) => [index("publications_entity_idx").on(t.target, t.entityId, t.id)],
);

/** PRIVATE: product cost per unit, versioned so order lines can cite the version used. */
export const costVersions = pgTable(
  "cost_versions",
  {
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    version: integer("version").notNull(),
    unitCostPaise: integer("unit_cost_paise").notNull(),
    effectiveFrom: date("effective_from").notNull(),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.variantId, t.version] })],
);

// ---------------------------------------------------------------- inventory

export const lotState = pgEnum("lot_state", ["unreleased", "released", "held", "expired", "written_off"]);

export const lots = pgTable(
  "lots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lotCode: text("lot_code").notNull().unique(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    packedOn: date("packed_on"),
    bestBefore: date("best_before").notNull(),
    state: lotState("state").notNull().default("unreleased"),
    holdReason: text("hold_reason"),
    createdAt: createdAt(),
  },
  (t) => [index("lots_variant_idx").on(t.variantId, t.bestBefore)],
);

export const movementKind = pgEnum("movement_kind", [
  "receive",
  "dispatch",
  "write_off",
  "adjust",
  "return_restock",
]);

/** Stock ledger. On-hand for a lot is the sum of its movements. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => lots.id),
    kind: movementKind("kind").notNull(),
    quantity: integer("quantity").notNull(),
    reason: text("reason"),
    orderId: uuid("order_id"),
    actorStaffId: uuid("actor_staff_id").references(() => staffUsers.id),
    at: createdAt(),
  },
  (t) => [
    index("movements_lot_idx").on(t.lotId),
    check("movement_nonzero", sql`${t.quantity} <> 0`),
    check(
      "movement_reason_required",
      sql`${t.kind} not in ('write_off', 'adjust') or ${t.reason} is not null`,
    ),
  ],
);

export const reservationStatus = pgEnum("reservation_status", ["live", "released", "consumed"]);

export const reservations = pgTable(
  "reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => lots.id),
    quantity: integer("quantity").notNull(),
    status: reservationStatus("status").notNull().default("live"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("reservations_lot_live_idx").on(t.lotId, t.status),
    check("reservation_positive", sql`${t.quantity} > 0`),
  ],
);

// ---------------------------------------------------------------- customers

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** PRIVATE contact fields. */
  email: text("email").unique(),
  phone: text("phone").unique(),
  name: text("name"),
  createdAt: createdAt(),
});

export const addresses = pgTable("addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id),
  label: text("label"),
  line1: text("line1").notNull(),
  line2: text("line2"),
  city: text("city").notNull(),
  state: text("state").notNull(),
  pin: text("pin").notNull(),
  phone: text("phone"),
  createdAt: createdAt(),
});

export const favourites = pgTable(
  "favourites",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.productId] })],
);

// ---------------------------------------------------------------- orders

export const salesChannel = pgEnum("sales_channel", ["website", "phone", "whatsapp", "retail", "wholesale"]);
/** Payment, fulfilment and refund states are independent (sign-off: Orders). */
export const paymentStatus = pgEnum("payment_status", [
  "unpaid",
  "pending",
  "paid",
  "failed",
  "expired",
  "late_capture_review",
  "invoiced",
]);
export const fulfilmentStatus = pgEnum("fulfilment_status", [
  "unfulfilled",
  "packing",
  "dispatched",
  "delivered",
  "returned",
  "cancelled",
]);
export const refundStatus = pgEnum("refund_status", ["none", "partial", "full"]);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    channel: salesChannel("channel").notNull(),
    /** For imported sales: the source system's order id. */
    externalOrderId: text("external_order_id"),
    customerId: uuid("customer_id").references(() => customers.id),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    shipPin: text("ship_pin"),
    shippingAddress: jsonb("shipping_address"),
    paymentStatus: paymentStatus("payment_status").notNull().default("unpaid"),
    fulfilmentStatus: fulfilmentStatus("fulfilment_status").notNull().default("unfulfilled"),
    refundStatus: refundStatus("refund_status").notNull().default("none"),
    currency: text("currency").notNull().default("INR"),
    merchandiseGrossPaise: integer("merchandise_gross_paise").notNull(),
    discountPaise: integer("discount_paise").notNull().default(0),
    shippingPaise: integer("shipping_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    grandTotalPaise: integer("grand_total_paise").notNull(),
    couponCode: text("coupon_code"),
    campaignId: text("campaign_id"),
    quoteVersion: text("quote_version"),
    idempotencyKey: text("idempotency_key"),
    idempotencyPayloadHash: text("idempotency_payload_hash"),
    saleDate: date("sale_date"),
    contactName: text("contact_name"),
    /** Stock is held until this time while the customer pays. */
    holdExpiresAt: ts("hold_expires_at"),
    paymentProvider: text("payment_provider"),
    providerOrderId: text("provider_order_id"),
    /** The captured payment this order was paid with. */
    providerPaymentId: text("provider_payment_id"),
    lastPaymentError: text("last_payment_error"),
    reviewReason: text("review_reason"),
    /**
     * Where the goods come from. website/dispatch: packed from our lots by
     * fulfilment staff. counter: handed over at sale, stock deducted then.
     * none: not from tracked stock (e.g. sold before lots were recorded).
     */
    fulfilmentSource: text("fulfilment_source").notNull().default("dispatch"),
    paidAt: ts("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("orders_idempotency_idx").on(t.idempotencyKey),
    uniqueIndex("orders_provider_order_idx").on(t.providerOrderId),
    index("orders_contact_email_idx").on(t.contactEmail),
    index("orders_hold_idx").on(t.paymentStatus, t.holdExpiresAt),
    uniqueIndex("orders_channel_external_idx").on(t.channel, t.externalOrderId),
    index("orders_customer_idx").on(t.customerId),
    check("order_currency_inr", sql`${t.currency} = 'INR'`),
  ],
);

/** Each line snapshots price, discount, tax and cost version at sale time. */
export const orderLines = pgTable(
  "order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    variantId: uuid("variant_id").references(() => variants.id),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    quantity: integer("quantity").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    mrpPaise: integer("mrp_paise"),
    discountPaise: integer("discount_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    priceRevision: integer("price_revision"),
    costVersion: integer("cost_version"),
    sourceLineId: text("source_line_id"),
  },
  (t) => [index("order_lines_order_idx").on(t.orderId), check("line_quantity_positive", sql`${t.quantity} > 0`)],
);

/** Dispatch links each line to the actual lots shipped. */
export const orderLineLots = pgTable(
  "order_line_lots",
  {
    orderLineId: uuid("order_line_id")
      .notNull()
      .references(() => orderLines.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => lots.id),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderLineId, t.lotId] })],
);

export const returnDecision = pgEnum("return_decision", ["restock", "discard"]);

/** Returned food is reviewed by staff before anything goes back into stock. */
export const orderReturns = pgTable(
  "order_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => lots.id),
    quantity: integer("quantity").notNull(),
    decision: returnDecision("decision").notNull(),
    note: text("note").notNull(),
    reviewedBy: uuid("reviewed_by")
      .notNull()
      .references(() => staffUsers.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_returns_order_idx").on(t.orderId), check("return_quantity_positive", sql`${t.quantity} > 0`)],
);

export const shipments = pgTable("shipments", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id),
  carrier: text("carrier"),
  trackingNumber: text("tracking_number"),
  trackingUrl: text("tracking_url"),
  dispatchedAt: ts("dispatched_at").notNull(),
  dispatchedBy: uuid("dispatched_by")
    .notNull()
    .references(() => staffUsers.id),
  /** What the courier charged for this parcel, when known. Null means not entered yet. */
  courierCostPaise: integer("courier_cost_paise"),
  /** Outer box, tape and filler for this parcel. */
  packagingCostPaise: integer("packaging_cost_paise"),
});

// ---------------------------------------------------------------- payments, refunds, finance

/** Provider webhook events, processed once each. */
export const paymentEvents = pgTable("payment_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  providerEventId: text("provider_event_id").notNull().unique(),
  orderId: uuid("order_id").references(() => orders.id),
  kind: text("kind").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  currency: text("currency").notNull(),
  payload: jsonb("payload"),
  receivedAt: createdAt(),
});

export const refundState = pgEnum("refund_state", ["requested", "submitted", "completed", "failed"]);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Stable operation id from the caller; replays return the original. */
    operationId: text("operation_id").notNull().unique(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    merchandisePaise: integer("merchandise_paise").notNull(),
    taxPaise: integer("tax_paise").notNull().default(0),
    shippingPaise: integer("shipping_paise").notNull().default(0),
    reason: text("reason").notNull(),
    stockReversed: boolean("stock_reversed").notNull().default(false),
    state: refundState("state").notNull().default("requested"),
    providerRefundId: text("provider_refund_id"),
    approvedBy: uuid("approved_by")
      .notNull()
      .references(() => staffUsers.id),
    createdAt: createdAt(),
    completedAt: ts("completed_at"),
  },
  (t) => [check("refund_nonnegative", sql`${t.merchandisePaise} >= 0 and ${t.taxPaise} >= 0 and ${t.shippingPaise} >= 0`)],
);

export const financeEventKind = pgEnum("finance_event_kind", [
  "capture",
  "refund",
  "credit_invoice",
  "collection",
  "gateway_fee",
  "payout",
  "bank_receipt",
  "expense",
  "marketing_spend",
]);

/**
 * Money ledger. Every event has a unique reference and an effective date.
 * Corrections are new rows pointing at the row they reverse; rows are never edited.
 */
export const financeEvents = pgTable(
  "finance_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: financeEventKind("kind").notNull(),
    reference: text("reference").notNull().unique(),
    effectiveDate: date("effective_date").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    orderId: uuid("order_id").references(() => orders.id),
    payoutReference: text("payout_reference"),
    channel: salesChannel("channel"),
    memo: text("memo"),
    reversalOf: integer("reversal_of"),
    actorStaffId: uuid("actor_staff_id").references(() => staffUsers.id),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [
    index("finance_kind_date_idx").on(t.kind, t.effectiveDate),
    index("finance_payout_idx").on(t.payoutReference),
  ],
);

export const discrepancyStatus = pgEnum("discrepancy_status", ["open", "resolved"]);

/** Money that does not add up, assigned to someone to investigate. */
export const financeDiscrepancies = pgTable("finance_discrepancies", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** What it is about, e.g. "bank:UTR123" or "payout:setl_ABC". */
  subject: text("subject").notNull(),
  differencePaise: integer("difference_paise").notNull(),
  description: text("description").notNull(),
  status: discrepancyStatus("status").notNull().default("open"),
  assignedTo: uuid("assigned_to").references(() => staffUsers.id),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => staffUsers.id),
  createdAt: createdAt(),
  resolvedBy: uuid("resolved_by").references(() => staffUsers.id),
  resolvedAt: ts("resolved_at"),
  resolution: text("resolution"),
});

// ---------------------------------------------------------------- delivery & offers

/** Owner-maintained serviceable PIN codes with their delivery fee. */
export const serviceablePins = pgTable(
  "serviceable_pins",
  {
    pin: text("pin").primaryKey(),
    feePaise: integer("fee_paise").notNull().default(0),
    etaDays: integer("eta_days"),
    active: boolean("active").notNull().default(true),
    updatedAt: createdAt(),
  },
  (t) => [check("pin_six_digits", sql`${t.pin} ~ '^[0-9]{6}$'`), check("pin_fee_nonnegative", sql`${t.feePaise} >= 0`)],
);

export const couponKind = pgEnum("coupon_kind", ["percent", "flat"]);

/** Dated offers. Empty `skus` means every pack. Percent is in basis points (1000 = 10%). */
export const coupons = pgTable(
  "coupons",
  {
    code: text("code").primaryKey(),
    kind: couponKind("kind").notNull(),
    value: integer("value").notNull(),
    skus: text("skus").array().notNull().default(sql`'{}'::text[]`),
    minSubtotalPaise: integer("min_subtotal_paise").notNull().default(0),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    active: boolean("active").notNull().default(true),
    campaignId: text("campaign_id"),
    /** Sales channel the code is for. Only "website" codes apply at checkout. */
    channel: text("channel").notNull().default("website"),
    /** Most discount the offer may give in total; it stops applying once reached. */
    budgetPaise: integer("budget_paise"),
    /** Drafts (marketing) apply only after the owner approves them. */
    approvedBy: uuid("approved_by").references(() => staffUsers.id),
    approvedAt: ts("approved_at"),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [check("coupon_value_positive", sql`${t.value} > 0`)],
);

// ---------------------------------------------------------------- customer sign-in & order challenges

export const codePurpose = pgEnum("code_purpose", ["sign_in", "track_order"]);

/** One-time codes sent to a customer's recorded email or phone. Only the hash is kept. */
export const customerCodes = pgTable(
  "customer_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purpose: codePurpose("purpose").notNull(),
    /** Normalised email or phone the code was sent to. */
    destination: text("destination").notNull(),
    orderId: uuid("order_id").references(() => orders.id),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("customer_codes_lookup_idx").on(t.purpose, t.destination)],
);

export const customerSessions = pgTable(
  "customer_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("customer_sessions_customer_idx").on(t.customerId)],
);

// ---------------------------------------------------------------- background jobs

export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "failed"]);

/**
 * Retryable background work (notifications, hold expiry follow-ups).
 * A worker claims due rows; failures back off and retry up to maxAttempts.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    /** Optional dedupe key: the same key is only queued once. */
    dedupeKey: text("dedupe_key").unique(),
    status: jobStatus("status").notNull().default("queued"),
    runAt: ts("run_at").notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    lastError: text("last_error"),
    createdAt: createdAt(),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("jobs_due_idx").on(t.status, t.runAt)],
);

/** What was sent to customers, for support and for checking in development. */
export const notifications = pgTable(
  "notifications",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channel: text("channel").notNull(),
    destination: text("destination").notNull(),
    template: text("template").notNull(),
    orderId: uuid("order_id").references(() => orders.id),
    /** Never holds one-time codes. */
    summary: text("summary").notNull(),
    provider: text("provider").notNull(),
    sentAt: createdAt(),
  },
  (t) => [index("notifications_order_idx").on(t.orderId)],
);
