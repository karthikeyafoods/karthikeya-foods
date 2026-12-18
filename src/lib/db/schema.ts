/**
 * One set of product, stock, order and financial records shared by the
 * public site, the customer store and the staff app (sign-off: Shared services).
 *
 * Money is always integer paise. Private fields (trade rates, costs, formulas,
 * customer contacts) live in columns that public queries never select.
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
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

/** Roles. The permission matrix (`role_permissions`) is edited in Staff → Roles. */
export const roles = pgTable(
  "roles",
  {
    key: text("key").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** "all": every location; "assigned": only the locations in `staff_locations`. */
    locationScope: text("location_scope").notNull().default("all"),
    /** Default roles cannot be deleted; custom roles can be archived. */
    isDefault: boolean("is_default").notNull().default(false),
    archivedAt: ts("archived_at"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [check("role_key_format", sql`${t.key} ~ '^[a-z][a-z0-9_]{1,39}$'`), check("role_location_scope", sql`${t.locationScope} in ('all', 'assigned')`)],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleKey: text("role_key")
      .notNull()
      .references(() => roles.key),
    permission: text("permission").notNull(),
    grantedBy: uuid("granted_by"),
    grantedAt: ts("granted_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roleKey, t.permission] })],
);

export const staffUsers = pgTable("staff_users", {
  counterId: uuid("counter_id"),
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  /** Legacy role, kept for older releases; null for roles they did not have. `roleKey` decides access. */
  role: staffRole("role"),
  roleKey: text("role_key").references(() => roles.key),
  phone: text("phone"),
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
    actorRoleKey: text("actor_role_key"),
    /** The store or location the action concerned, if any. */
    locationId: uuid("location_id"),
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

// ---------------------------------------------------------------- stores and locations

export const locationKind = pgEnum("location_kind", ["warehouse", "kitchen", "store", "online", "wholesale"]);

/** Warehouse, production kitchen, retail stores, the online shop and wholesale. Each keeps its own stock. */
export const locations = pgTable(
  "locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    kind: locationKind("kind").notNull(),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    state: text("state"),
    pin: text("pin"),
    phone: text("phone"),
    email: text("email"),
    gstin: text("gstin"),
    /** Invoice numbers at this location start with this prefix. */
    invoicePrefix: text("invoice_prefix"),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("location_code_format", sql`${t.code} ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'`),
    check("location_pin_format", sql`${t.pin} is null or ${t.pin} ~ '^[0-9]{6}$'`),
    check("location_invoice_prefix_format", sql`${t.invoicePrefix} is null or ${t.invoicePrefix} ~ '^[A-Z0-9][A-Z0-9/-]{0,11}$'`),
  ],
);

export const staffLocations = pgTable(
  "staff_locations",
  {
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffUsers.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    assignedBy: uuid("assigned_by").references(() => staffUsers.id),
    assignedAt: ts("assigned_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.locationId] })],
);

/** Billing counters (tills) at a store. */
export const billingCounters = pgTable(
  "billing_counters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("billing_counter_code_idx").on(t.locationId, t.code), check("counter_code_format", sql`${t.code} ~ '^[A-Z0-9][A-Z0-9-]{0,9}$'`)],
);

// ---------------------------------------------------------------- catalogue

/** Legacy fixed categories. New products use `products.category_code` instead. */
export const category = pgEnum("category", ["podi", "pickle"]);
export const publishState = pgEnum("publish_state", ["draft", "published", "archived"]);

/**
 * Categories and subcategories, managed in Staff → Products → Categories.
 * `code` is what products and the API use; `slug` is the shop URL (/shop/<slug>).
 */
export const categories = pgTable(
  "categories",
  {
    code: text("code").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    nameTe: text("name_te"),
    description: text("description"),
    parentCode: text("parent_code").references((): AnyPgColumn => categories.code),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("category_code_format", sql`${t.code} ~ '^[a-z][a-z0-9_]{1,30}$'`),
    check("category_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("category_not_own_parent", sql`${t.parentCode} is null or ${t.parentCode} <> ${t.code}`),
  ],
);

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  /** Legacy column, kept for older releases. Null for categories added later. */
  category: category("category"),
  categoryCode: text("category_code").references(() => categories.code),
  publishState: publishState("publish_state").notNull().default("draft"),
  /** Revision currently shown to customers. Null until first publication. */
  publishedRevision: integer("published_revision"),
  featured: boolean("featured").notNull().default(false),
  bestseller: boolean("bestseller").notNull().default(false),
  /** Sold on the website / at store counters. */
  availableOnline: boolean("available_online").notNull().default(true),
  availableInStore: boolean("available_in_store").notNull().default(true),
  createdAt: createdAt(),
});

/** Business settings the owner changes in Staff → Settings (e.g. the default retailer margin). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => staffUsers.id),
  updatedAt: ts("updated_at").notNull().defaultNow(),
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
    nameTe: text("name_te"),
    descriptionTe: text("description_te"),
    ingredientsTe: text("ingredients_te"),
    /** "veg" or "non_veg"; null until the owner confirms it. */
    vegType: text("veg_type"),
    /** Nutrition panel as approved for the label: [{ label, per100g }]. */
    nutrition: jsonb("nutrition"),
    usage: text("usage"),
    usageTe: text("usage_te"),
    shelfLifeDays: integer("shelf_life_days"),
    /** Manufacturer / packer and licence text exactly as printed on the label. */
    manufacturing: text("manufacturing"),
    /** Image storage keys or URLs: product photos and label artwork. */
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    labelImages: text("label_images").array().notNull().default(sql`'{}'::text[]`),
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
    /** Planning only (production plans). Never saleable stock. */
    plannedPacks: integer("planned_packs"),
    /** Pack size label for non-standard sizes, e.g. "Family pack". Weight stays the source of truth. */
    label: text("label"),
    barcode: text("barcode").unique(),
    availableOnline: boolean("available_online").notNull().default(true),
    availableInStore: boolean("available_in_store").notNull().default(true),
    /** Warn when sellable stock falls to this many packs. */
    minStockAlert: integer("min_stock_alert"),
    createdAt: createdAt(),
  },
  (t) => [
    index("variants_product_idx").on(t.productId),
    check("variant_barcode_format", sql`${t.barcode} is null or ${t.barcode} ~ '^[0-9A-Za-z-]{4,32}$'`),
    check("variant_min_stock_nonnegative", sql`${t.minStockAlert} is null or ${t.minStockAlert} >= 0`),
  ],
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
    /** PRIVATE: shopkeeper (retailer) supply rate. Owner and finance only. */
    tradeRatePaise: integer("trade_rate_paise"),
    /** PRIVATE: distributor rate. */
    distributorRatePaise: integer("distributor_rate_paise"),
    /** PRIVATE: lowest price a counter may sell at without a manager. */
    minimumPricePaise: integer("minimum_price_paise"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    publishedBy: uuid("published_by").references(() => staffUsers.id),
    publishedAt: ts("published_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.variantId, t.revision] }),
    check("price_nonnegative", sql`coalesce(${t.mrpPaise}, 0) >= 0 and coalesce(${t.sellingPricePaise}, 0) >= 0 and coalesce(${t.tradeRatePaise}, 0) >= 0`),
    check("price_private_nonnegative", sql`coalesce(${t.distributorRatePaise}, 0) >= 0 and coalesce(${t.minimumPricePaise}, 0) >= 0`),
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
  "transfer_out",
  "transfer_in",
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
    /** Finished packs made by a production batch. */
    batchId: uuid("batch_id"),
    /**
     * Where the stock is. Null = main stock (the website sells from it).
     * A store's stock of a lot is the sum of that lot's movements at the store.
     */
    locationId: uuid("location_id").references(() => locations.id),
    transferId: uuid("transfer_id"),
    at: createdAt(),
  },
  (t) => [
    index("movements_lot_idx").on(t.lotId),
    index("movements_location_idx").on(t.locationId, t.lotId),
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
    /** The store that made the sale (store counter bills). Null = website / main stock. */
    locationId: uuid("location_id").references(() => locations.id),
    /** Retailer or distributor this trade order is for. */
    tradeAccountId: uuid("trade_account_id"),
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
    /** Set while one request is sending this refund to the provider, so a second never sends it again. */
    submitClaimedAt: ts("submit_claimed_at"),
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
  "supplier_payment",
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
    /** Expense category (expenses only). */
    category: text("category"),
    /** The store an expense belongs to; null = company-wide. */
    locationId: uuid("location_id").references(() => locations.id),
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
    /** A running job whose lease has passed was interrupted, and is picked up again. */
    lockedUntil: ts("locked_until"),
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
    /** The job that sent it: one record per job, however often the job is retried. */
    jobId: bigint("job_id", { mode: "number" }).unique(),
    sentAt: createdAt(),
  },
  (t) => [index("notifications_order_idx").on(t.orderId)],
);

// ---------------------------------------------------------------- stock transfers

export const transferStatus = pgEnum("transfer_status", ["requested", "approved", "in_transit", "received", "rejected", "cancelled"]);

/**
 * Stock moving between main stock (null) and a location, or between
 * locations. requested → approved → in_transit (dispatched) → received.
 * Shortage and damage are recorded on receipt.
 */
export const stockTransfers = pgTable(
  "stock_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull().unique(),
    fromLocationId: uuid("from_location_id").references(() => locations.id),
    toLocationId: uuid("to_location_id").references(() => locations.id),
    status: transferStatus("status").notNull().default("requested"),
    note: text("note"),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => staffUsers.id),
    approvedBy: uuid("approved_by").references(() => staffUsers.id),
    dispatchedBy: uuid("dispatched_by").references(() => staffUsers.id),
    receivedBy: uuid("received_by").references(() => staffUsers.id),
    requestedAt: ts("requested_at").notNull().defaultNow(),
    approvedAt: ts("approved_at"),
    dispatchedAt: ts("dispatched_at"),
    receivedAt: ts("received_at"),
    closeReason: text("close_reason"),
  },
  (t) => [
    index("transfers_status_idx").on(t.status),
    check("transfer_two_places", sql`${t.fromLocationId} is distinct from ${t.toLocationId}`),
  ],
);

export const stockTransferLines = pgTable(
  "stock_transfer_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => stockTransfers.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull(),
    /** Lots picked at dispatch: [{ lotId, quantity }]. */
    picks: jsonb("picks"),
    receivedQuantity: integer("received_quantity"),
    damagedQuantity: integer("damaged_quantity"),
    shortQuantity: integer("short_quantity"),
  },
  (t) => [
    index("transfer_lines_transfer_idx").on(t.transferId),
    check("transfer_line_positive", sql`${t.quantity} > 0`),
    check(
      "transfer_line_receipt",
      sql`${t.receivedQuantity} is null or (${t.receivedQuantity} >= 0 and ${t.damagedQuantity} >= 0 and ${t.shortQuantity} >= 0 and ${t.receivedQuantity} + ${t.damagedQuantity} + ${t.shortQuantity} = ${t.quantity})`,
    ),
  ],
);

// ---------------------------------------------------------------- store counters (POS)

export const shiftStatus = pgEnum("shift_status", ["open", "closed"]);

/** A cashier's shift at a counter, with the cash drawer count at each end. */
export const posShifts = pgTable(
  "pos_shifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    counterId: uuid("counter_id")
      .notNull()
      .references(() => billingCounters.id),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffUsers.id),
    status: shiftStatus("status").notNull().default("open"),
    openingCashPaise: integer("opening_cash_paise").notNull(),
    openedAt: ts("opened_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    closedBy: uuid("closed_by").references(() => staffUsers.id),
    expectedCashPaise: integer("expected_cash_paise"),
    countedCashPaise: integer("counted_cash_paise"),
    closeNote: text("close_note"),
  },
  (t) => [
    // One open shift per counter.
    uniqueIndex("pos_shift_open_counter_idx").on(t.counterId).where(sql`${t.status} = 'open'`),
    check("pos_shift_cash_nonnegative", sql`${t.openingCashPaise} >= 0 and coalesce(${t.countedCashPaise}, 0) >= 0`),
  ],
);

export const posBillStatus = pgEnum("pos_bill_status", ["held", "completed", "voided"]);

/**
 * A counter bill. Held bills keep the cart; completing one creates the
 * retail order, takes the stock from this store's shelf and gives it an
 * invoice number, all in one transaction, exactly once.
 */
export const posBills = pgTable(
  "pos_bills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Sent by the till for every completion; a retry returns the same bill. */
    clientKey: text("client_key").notNull().unique(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    counterId: uuid("counter_id")
      .notNull()
      .references(() => billingCounters.id),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => posShifts.id),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffUsers.id),
    status: posBillStatus("status").notNull().default("held"),
    /** Held cart: [{ sku, quantity, discountPaise }]. */
    cart: jsonb("cart").notNull(),
    customerName: text("customer_name"),
    customerPhone: text("customer_phone"),
    invoiceNumber: text("invoice_number").unique(),
    orderId: uuid("order_id").references(() => orders.id),
    totalPaise: integer("total_paise"),
    holdLabel: text("hold_label"),
    createdAt: createdAt(),
    completedAt: ts("completed_at"),
    voidedAt: ts("voided_at"),
    voidReason: text("void_reason"),
  },
  (t) => [index("pos_bills_shift_idx").on(t.shiftId, t.status), index("pos_bills_location_idx").on(t.locationId, t.completedAt)],
);

export const posPaymentMethod = pgEnum("pos_payment_method", ["cash", "upi", "card", "credit"]);
export const posPaymentStatus = pgEnum("pos_payment_status", ["pending", "confirmed", "failed"]);

/** Payments against a bill. UPI and card start pending until the cashier confirms the money arrived. */
export const posPayments = pgTable(
  "pos_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => posBills.id),
    method: posPaymentMethod("method").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    /** Cash handed over (cash only); change = tendered − amount. */
    tenderedPaise: integer("tendered_paise"),
    status: posPaymentStatus("status").notNull(),
    reference: text("reference"),
    confirmedBy: uuid("confirmed_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [index("pos_payments_bill_idx").on(t.billId), check("pos_payment_positive", sql`${t.amountPaise} > 0`)],
);

export const cashMovementKind = pgEnum("cash_movement_kind", ["sale", "refund", "pay_in", "pay_out"]);

/** Cash in and out of a drawer during a shift (sales, refunds, float top-ups, petty payouts). */
export const cashMovements = pgTable(
  "cash_movements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => posShifts.id),
    kind: cashMovementKind("kind").notNull(),
    /** Positive into the drawer, negative out. */
    amountPaise: integer("amount_paise").notNull(),
    billId: uuid("bill_id").references(() => posBills.id),
    reason: text("reason"),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffUsers.id),
    at: createdAt(),
  },
  (t) => [index("cash_movements_shift_idx").on(t.shiftId), check("cash_movement_nonzero", sql`${t.amountPaise} <> 0`)],
);

/** Invoice numbering per location and financial year: <prefix>/<FY>/<sequence>. */
export const invoiceSequences = pgTable(
  "invoice_sequences",
  {
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    financialYear: text("financial_year").notNull(),
    lastNumber: integer("last_number").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.locationId, t.financialYear] })],
);

/** Goods returned at a counter against a completed bill. */
export const posReturns = pgTable(
  "pos_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull().unique(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => posBills.id),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => posShifts.id),
    /** [{ sku, quantity, restock, amountPaise }] */
    lines: jsonb("lines").notNull(),
    refundMethod: posPaymentMethod("refund_method").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    reason: text("reason").notNull(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [index("pos_returns_bill_idx").on(t.billId), check("pos_return_positive", sql`${t.amountPaise} > 0`)],
);

// ---------------------------------------------------------------- materials, purchasing, production

export const materialKind = pgEnum("material_kind", ["raw", "packaging"]);
/** Quantities are whole base units: grams, millilitres or pieces. */
export const materialUnit = pgEnum("material_unit", ["g", "ml", "pcs"]);

export const materials = pgTable(
  "materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    kind: materialKind("kind").notNull(),
    unit: materialUnit("unit").notNull(),
    minStock: integer("min_stock"),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [check("material_code_format", sql`${t.code} ~ '^[A-Z0-9][A-Z0-9-]{1,29}$'`), check("material_min_stock", sql`${t.minStock} is null or ${t.minStock} >= 0`)],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    gstin: text("gstin"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    paymentTermsDays: integer("payment_terms_days"),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [check("supplier_code_format", sql`${t.code} ~ '^[A-Z0-9][A-Z0-9-]{1,29}$'`)],
);

export const purchaseOrderStatus = pgEnum("purchase_order_status", ["draft", "approved", "partly_received", "received", "cancelled"]);

export const purchaseOrders = pgTable("purchase_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull().unique(),
  supplierId: uuid("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  status: purchaseOrderStatus("status").notNull().default("draft"),
  expectedOn: date("expected_on"),
  note: text("note"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => staffUsers.id),
  approvedBy: uuid("approved_by").references(() => staffUsers.id),
  createdAt: createdAt(),
  approvedAt: ts("approved_at"),
  closeReason: text("close_reason"),
});

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseOrderId: uuid("purchase_order_id")
      .notNull()
      .references(() => purchaseOrders.id),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    quantity: integer("quantity").notNull(),
    /** Agreed price for the whole line, before GST. */
    linePaise: integer("line_paise").notNull(),
    gstBp: integer("gst_bp"),
    receivedQuantity: integer("received_quantity").notNull().default(0),
  },
  (t) => [
    index("po_lines_po_idx").on(t.purchaseOrderId),
    check("po_line_positive", sql`${t.quantity} > 0 and ${t.linePaise} >= 0 and ${t.receivedQuantity} >= 0 and (${t.gstBp} is null or ${t.gstBp} between 0 and 2800)`),
  ],
);

/** A goods receipt note: what arrived from a supplier, with or without a purchase order. */
export const goodsReceipts = pgTable("goods_receipts", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull().unique(),
  supplierId: uuid("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrders.id),
  receivedOn: date("received_on").notNull(),
  supplierChallan: text("supplier_challan"),
  note: text("note"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => staffUsers.id),
  createdAt: createdAt(),
});

export const materialLotState = pgEnum("material_lot_state", ["pending_qc", "released", "rejected"]);

/** A received lot of a raw or packaging material. Quality must release it before production can use it. */
export const materialLots = pgTable(
  "material_lots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lotCode: text("lot_code").notNull().unique(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    goodsReceiptId: uuid("goods_receipt_id").references(() => goodsReceipts.id),
    purchaseOrderLineId: uuid("purchase_order_line_id").references(() => purchaseOrderLines.id),
    receivedQuantity: integer("received_quantity").notNull(),
    /** Total cost of the lot before GST; null until known (costs are then flagged incomplete). */
    costPaise: integer("cost_paise"),
    receivedOn: date("received_on").notNull(),
    bestBefore: date("best_before"),
    state: materialLotState("state").notNull().default("pending_qc"),
    qcBy: uuid("qc_by").references(() => staffUsers.id),
    qcAt: ts("qc_at"),
    qcNote: text("qc_note"),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("material_lots_material_idx").on(t.materialId, t.bestBefore),
    check("material_lot_quantities", sql`${t.receivedQuantity} > 0 and (${t.costPaise} is null or ${t.costPaise} >= 0)`),
  ],
);

export const materialMovementKind = pgEnum("material_movement_kind", ["receive", "issue", "return", "write_off", "adjust", "supplier_return"]);

/** Material ledger. On-hand for a material lot is the sum of its movements. */
export const materialMovements = pgTable(
  "material_movements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    materialLotId: uuid("material_lot_id")
      .notNull()
      .references(() => materialLots.id),
    kind: materialMovementKind("kind").notNull(),
    quantity: integer("quantity").notNull(),
    batchId: uuid("batch_id"),
    reason: text("reason"),
    actorStaffId: uuid("actor_staff_id").references(() => staffUsers.id),
    at: createdAt(),
  },
  (t) => [index("material_movements_lot_idx").on(t.materialLotId), check("material_movement_nonzero", sql`${t.quantity} <> 0`)],
);

export const supplierInvoiceStatus = pgEnum("supplier_invoice_status", ["open", "paid", "cancelled"]);

/** A supplier's bill. Payments are recorded against it; the balance is what is still owed. */
export const supplierInvoices = pgTable(
  "supplier_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    invoiceNumber: text("invoice_number").notNull(),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date"),
    goodsReceiptId: uuid("goods_receipt_id").references(() => goodsReceipts.id),
    taxablePaise: integer("taxable_paise").notNull(),
    taxPaise: integer("tax_paise").notNull().default(0),
    totalPaise: integer("total_paise").notNull(),
    status: supplierInvoiceStatus("status").notNull().default("open"),
    note: text("note"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("supplier_invoice_number_idx").on(t.supplierId, t.invoiceNumber),
    check("supplier_invoice_amounts", sql`${t.taxablePaise} >= 0 and ${t.taxPaise} >= 0 and ${t.totalPaise} = ${t.taxablePaise} + ${t.taxPaise}`),
  ],
);

export const supplierEntryKind = pgEnum("supplier_entry_kind", ["payment", "debit_note"]);

/** Money paid to a supplier, or a debit note (goods returned / price corrected). Append-only; reversals point back. */
export const supplierEntries = pgTable(
  "supplier_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    supplierInvoiceId: uuid("supplier_invoice_id").references(() => supplierInvoices.id),
    kind: supplierEntryKind("kind").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    effectiveDate: date("effective_date").notNull(),
    method: text("method"),
    memo: text("memo"),
    reversalOf: uuid("reversal_of"),
    actorStaffId: uuid("actor_staff_id")
      .notNull()
      .references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [index("supplier_entries_supplier_idx").on(t.supplierId), check("supplier_entry_nonzero", sql`${t.amountPaise} <> 0`)],
);

export const recipeStatus = pgEnum("recipe_status", ["draft", "approved", "retired"]);

/**
 * A confidential recipe (bill of materials) for one product. Quantities are
 * entered by people with production.recipes and never invented by the system.
 * Only an approved version can be used, and someone other than its author
 * must approve it.
 */
export const recipes = pgTable(
  "recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    version: integer("version").notNull(),
    status: recipeStatus("status").notNull().default("draft"),
    /** Expected finished powder from one batch of the lines below, in grams. */
    yieldGrams: integer("yield_grams").notNull(),
    method: text("method"),
    note: text("note"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => staffUsers.id),
    approvedBy: uuid("approved_by").references(() => staffUsers.id),
    createdAt: createdAt(),
    approvedAt: ts("approved_at"),
  },
  (t) => [uniqueIndex("recipes_product_version_idx").on(t.productId, t.version), check("recipe_yield_positive", sql`${t.yieldGrams} > 0`)],
);

export const recipeLines = pgTable(
  "recipe_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    quantity: integer("quantity").notNull(),
  },
  (t) => [uniqueIndex("recipe_lines_material_idx").on(t.recipeId, t.materialId), check("recipe_line_positive", sql`${t.quantity} > 0`)],
);

export const batchStatus = pgEnum("batch_status", ["planned", "in_progress", "awaiting_qc", "released", "rejected", "cancelled"]);

/**
 * A production batch: planned from an approved recipe, materials issued
 * from released lots (earliest expiry first), finished packs counted,
 * then released or rejected by quality. Nothing is released automatically.
 */
export const productionBatches = pgTable(
  "production_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull().unique(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    plannedPacks: integer("planned_packs").notNull(),
    /** How many recipe yields this batch makes (scale × recipe = issue). Stored in thousandths. */
    scaleMilli: integer("scale_milli").notNull(),
    status: batchStatus("status").notNull().default("planned"),
    lotId: uuid("lot_id").references(() => lots.id),
    packsMade: integer("packs_made"),
    outputGrams: integer("output_grams"),
    lossGrams: integer("loss_grams"),
    materialCostPaise: integer("material_cost_paise"),
    labourPaise: integer("labour_paise"),
    overheadPaise: integer("overhead_paise"),
    /** False when any material lot had no cost, or labour/overhead were not entered. */
    costComplete: boolean("cost_complete"),
    unitCostPaise: integer("unit_cost_paise"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => staffUsers.id),
    startedBy: uuid("started_by").references(() => staffUsers.id),
    completedBy: uuid("completed_by").references(() => staffUsers.id),
    qcBy: uuid("qc_by").references(() => staffUsers.id),
    createdAt: createdAt(),
    startedAt: ts("started_at"),
    completedAt: ts("completed_at"),
    qcAt: ts("qc_at"),
    qcNote: text("qc_note"),
  },
  (t) => [
    index("batches_status_idx").on(t.status),
    check("batch_quantities", sql`${t.plannedPacks} > 0 and ${t.scaleMilli} > 0 and coalesce(${t.packsMade}, 0) >= 0 and coalesce(${t.lossGrams}, 0) >= 0`),
  ],
);

/** Material lots issued to a batch, with their cost share. */
export const batchMaterials = pgTable(
  "batch_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id),
    materialLotId: uuid("material_lot_id")
      .notNull()
      .references(() => materialLots.id),
    quantity: integer("quantity").notNull(),
    costPaise: integer("cost_paise"),
  },
  (t) => [index("batch_materials_batch_idx").on(t.batchId), check("batch_material_positive", sql`${t.quantity} > 0`)],
);

// ---------------------------------------------------------------- trade (retailers and distributors)

export const tradeKind = pgEnum("trade_kind", ["retailer", "distributor"]);

export const tradeAccounts = pgTable(
  "trade_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    kind: tradeKind("kind").notNull(),
    gstin: text("gstin"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    /** Null = no credit: every order must be paid before dispatch. */
    creditLimitPaise: integer("credit_limit_paise"),
    paymentTermsDays: integer("payment_terms_days"),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").references(() => staffUsers.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("trade_code_format", sql`${t.code} ~ '^[A-Z0-9][A-Z0-9-]{1,29}$'`),
    check("trade_credit_nonnegative", sql`${t.creditLimitPaise} is null or ${t.creditLimitPaise} >= 0`),
  ],
);
