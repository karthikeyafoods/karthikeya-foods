export const STAFF_ROLES = ["owner", "finance", "fulfilment", "marketing"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/**
 * Server-enforced permissions from the sign-off.
 * Owner approves prices, publishing, refunds, team access and exports.
 * Finance enters costs, reconciles payouts and exports financial reports.
 * Fulfilment handles lots, packing and necessary delivery details.
 * Marketing drafts copy and sees aggregate results.
 */
export const PERMISSIONS = {
  "catalogue.view": ["owner", "finance", "fulfilment", "marketing"],
  "catalogue.view_private_prices": ["owner", "finance"],
  "catalogue.export_prices": ["owner", "finance"],
  "catalogue.edit_content": ["owner", "marketing"],
  "catalogue.edit_prices": ["owner", "finance"],
  "catalogue.import": ["owner", "finance"],
  "catalogue.publish": ["owner"],
  "orders.view": ["owner", "finance", "fulfilment"],
  "orders.import": ["owner", "finance", "fulfilment"],
  "inventory.manage": ["owner", "fulfilment"],
  "fulfilment.dispatch": ["owner", "fulfilment"],
  "orders.cancel": ["owner"],
  "delivery.manage": ["owner"],
  "offers.manage": ["owner", "marketing"],
  "refunds.approve": ["owner"],
  "finance.manage": ["owner", "finance"],
  "marketing.spend": ["owner", "finance", "marketing"],
  "reports.full": ["owner", "finance"],
  "reports.aggregate": ["owner", "finance", "marketing"],
  "staff.manage": ["owner"],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function rolesFor(permission: Permission): readonly StaffRole[] {
  return PERMISSIONS[permission];
}

export function can(role: StaffRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
}
