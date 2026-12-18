/**
 * Roles and permissions.
 *
 * Permissions are fixed in code (each one guards server actions). Which role
 * has which permission is data: the `role_permissions` table, editable in
 * Staff → Roles. The defaults below are what migration 0006 loads; later
 * changes live only in the database.
 *
 * Rules no edit can change (enforced in `src/lib/auth/access.ts`):
 * - Super Admin always has every permission, including ones added later.
 * - Only a Super Admin grants Super Admin or Admin, or edits the Admin role.
 * - Nobody edits the role they hold (except a Super Admin), or grants a
 *   permission they do not have themselves.
 * - The last active Super Admin cannot be disabled or given another role.
 */

/** The four roles from the original sign-off, still written to `staff_users.role` for older releases. */
export const STAFF_ROLES = ["owner", "finance", "fulfilment", "marketing"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const SUPER_ADMIN = "super_admin";
export const ADMIN = "admin";

/** Default roles. Custom roles can be added; these keys stay. */
export const DEFAULT_ROLES = [
  { key: SUPER_ADMIN, name: "Super Admin / Owner", locationScope: "all", description: "Everything, including ownership, roles and protected settings." },
  { key: ADMIN, name: "Admin", locationScope: "all", description: "All business management. Cannot change ownership or become Super Admin." },
  { key: "store_manager", name: "Store Manager", locationScope: "assigned", description: "Runs assigned stores: billing, stock, store orders and store summaries." },
  { key: "cashier", name: "Billing Executive / Cashier", locationScope: "assigned", description: "Bills at an assigned counter. No costs, profits, price changes or exports." },
  { key: "inventory", name: "Inventory Executive", locationScope: "assigned", description: "Inward stock, counts, batches, expiry and approved transfers." },
  { key: "production", name: "Production Executive", locationScope: "assigned", description: "Production batches, raw materials, consumption, wastage and finished goods." },
  { key: "accountant", name: "Accountant / Finance", locationScope: "all", description: "Finance, expenses, reconciliation, tax reports and financial exports." },
  { key: "fulfilment", name: "Packing and Fulfilment", locationScope: "all", description: "Picking, packing, dispatch and returns." },
  { key: "marketing", name: "Marketing Executive", locationScope: "all", description: "Offers, product content and aggregate reports." },
  { key: "auditor", name: "Read-only Auditor", locationScope: "all", description: "Reads the modules granted to it. Changes nothing." },
] as const;

export type RoleKey = string;
export type LocationScope = "all" | "assigned";

/** Legacy role → its role today. */
export const LEGACY_ROLE_KEY: Record<StaffRole, RoleKey> = { owner: SUPER_ADMIN, finance: "accountant", fulfilment: "fulfilment", marketing: "marketing" };

/** Role today → the legacy value for `staff_users.role` (null for roles older releases did not have). */
export function legacyRoleFor(roleKey: RoleKey): StaffRole | null {
  return (Object.entries(LEGACY_ROLE_KEY).find(([, key]) => key === roleKey)?.[0] as StaffRole | undefined) ?? null;
}

/** Every permission, grouped for the Roles screen. Names from before this release are unchanged. */
export const PERMISSION_CATALOGUE = {
  "catalogue.view": { group: "Products", label: "View products and pack sizes" },
  "catalogue.edit_content": { group: "Products", label: "Create and edit products, categories and content" },
  "catalogue.publish": { group: "Products", label: "Publish, archive and roll back products and prices" },
  "catalogue.edit_prices": { group: "Products", label: "Change prices (draft)" },
  "catalogue.view_private_prices": { group: "Products", label: "See retailer and distributor prices" },
  "catalogue.export_prices": { group: "Products", label: "Export prices" },
  "catalogue.import": { group: "Products", label: "Import products and prices from CSV" },
  "costs.view": { group: "Products", label: "See purchase and production costs" },

  "orders.view": { group: "Orders", label: "View online orders" },
  "orders.import": { group: "Orders", label: "Import offline sales" },
  "orders.cancel": { group: "Orders", label: "Cancel unpaid orders" },
  "fulfilment.dispatch": { group: "Orders", label: "Pack, dispatch and record returns" },
  "refunds.approve": { group: "Orders", label: "Approve refunds and payment reviews" },
  "customers.view": { group: "Customers", label: "View customers" },

  "inventory.manage": { group: "Inventory", label: "Receive stock, lots, counts and adjustments" },
  "stock.transfer": { group: "Inventory", label: "Request, dispatch and receive stock transfers" },
  "stock.transfer_approve": { group: "Inventory", label: "Approve stock transfers" },
  "production.manage": { group: "Production", label: "Run production batches and record consumption" },
  "production.recipes": { group: "Production", label: "See and edit confidential recipes" },
  "production.approve": { group: "Production", label: "Release or reject production batches" },
  "purchases.manage": { group: "Purchases", label: "Suppliers, purchase orders and goods received" },
  "wholesale.manage": { group: "Wholesale", label: "Retailers, trade orders, credit and collections" },

  "pos.bill": { group: "Store billing", label: "Create bills at an assigned counter" },
  "pos.discount": { group: "Store billing", label: "Give discounts within the allowed limit" },
  "pos.manage": { group: "Store billing", label: "Approve returns and cancellations, close shifts, settle the day" },

  "delivery.manage": { group: "Delivery", label: "Delivery areas and fees" },
  "offers.manage": { group: "Offers", label: "Create and edit offers and coupons" },
  "offers.approve": { group: "Offers", label: "Approve offers" },

  "finance.manage": { group: "Finance", label: "Costs, expenses, payouts, deposits and reconciliation" },
  "marketing.spend": { group: "Finance", label: "Record marketing spend" },
  "profit.view": { group: "Finance", label: "See profit and margin" },
  "reports.full": { group: "Reports", label: "Full financial reports and exports" },
  "reports.aggregate": { group: "Reports", label: "Aggregate sales reports" },

  "website.manage": { group: "Website", label: "Banners, featured products and page content" },
  "locations.view": { group: "Stores", label: "View stores and locations" },
  "locations.manage": { group: "Stores", label: "Create and edit stores, locations and counters" },
  "staff.manage": { group: "Employees", label: "Add employees, assign roles and stores, reset access" },
  "roles.manage": { group: "Employees", label: "Edit roles and the permission matrix" },
  "audit.view": { group: "Security", label: "Search the audit log" },
  "settings.manage": { group: "Security", label: "Business settings" },
  "backup.view": { group: "Security", label: "See backup and health status" },
} as const satisfies Record<string, { group: string; label: string }>;

export type Permission = keyof typeof PERMISSION_CATALOGUE;
export const ALL_PERMISSIONS = Object.keys(PERMISSION_CATALOGUE) as Permission[];

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && Object.hasOwn(PERMISSION_CATALOGUE, value);
}

/** What each default role starts with. Loaded once by migration 0006. */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, readonly Permission[]> = {
  [SUPER_ADMIN]: ALL_PERMISSIONS,
  [ADMIN]: ALL_PERMISSIONS,
  store_manager: ["catalogue.view", "orders.view", "customers.view", "inventory.manage", "stock.transfer", "pos.bill", "pos.discount", "pos.manage", "reports.aggregate", "locations.view"],
  cashier: ["catalogue.view", "pos.bill", "pos.discount"],
  inventory: ["catalogue.view", "inventory.manage", "stock.transfer", "locations.view"],
  production: ["catalogue.view", "production.manage", "locations.view"],
  // The original finance role's permissions, plus the new modules finance uses.
  accountant: [
    "catalogue.view", "catalogue.view_private_prices", "catalogue.export_prices", "catalogue.edit_prices", "catalogue.import", "costs.view", "profit.view",
    "orders.view", "orders.import", "customers.view", "finance.manage", "marketing.spend", "reports.full", "reports.aggregate", "purchases.manage", "wholesale.manage", "locations.view",
  ],
  fulfilment: ["catalogue.view", "orders.view", "orders.import", "inventory.manage", "fulfilment.dispatch"],
  marketing: ["catalogue.view", "catalogue.edit_content", "offers.manage", "marketing.spend", "reports.aggregate", "website.manage"],
  auditor: ["catalogue.view", "orders.view", "reports.aggregate", "audit.view", "locations.view"],
};

/**
 * Which legacy roles had a permission by default. Kept for the API
 * specification and older tests.
 */
export function rolesFor(permission: Permission): readonly StaffRole[] {
  return STAFF_ROLES.filter((role) => (DEFAULT_ROLE_PERMISSIONS[LEGACY_ROLE_KEY[role]] ?? []).includes(permission));
}

/** Default roles that start with a permission, for the API documentation. */
export function defaultRolesFor(permission: Permission): string[] {
  return DEFAULT_ROLES.filter((role) => DEFAULT_ROLE_PERMISSIONS[role.key]?.includes(permission)).map((role) => role.key);
}

/** Anything that can say what it may do: a signed-in staff member, or an actor in tests. */
export type Permitted = { roleKey?: RoleKey | null; role?: StaffRole | null; permissions?: readonly string[] };

/**
 * May this staff member do this? Uses the permissions loaded from the
 * database at sign-in, or the defaults for a bare legacy role.
 */
export function can(who: Permitted | StaffRole | null | undefined, permission: Permission): boolean {
  if (!who) return false;
  if (typeof who === "string") return (DEFAULT_ROLE_PERMISSIONS[LEGACY_ROLE_KEY[who]] ?? []).includes(permission);
  if (isSuperAdmin(who)) return true;
  if (who.permissions) return who.permissions.includes(permission);
  const key = who.roleKey ?? (who.role ? LEGACY_ROLE_KEY[who.role] : null);
  return key ? (DEFAULT_ROLE_PERMISSIONS[key] ?? []).includes(permission) : false;
}

export function isSuperAdmin(who: Permitted | null | undefined): boolean {
  if (!who) return false;
  return who.roleKey ? who.roleKey === SUPER_ADMIN : who.role === "owner";
}
