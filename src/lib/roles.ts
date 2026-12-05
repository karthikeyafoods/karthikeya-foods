export const STAFF_ROLES = ["owner", "finance", "fulfilment", "marketing"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function readStaffRole(request: Request): StaffRole | null {
  const value = request.headers.get("x-staff-role");
  if (value && (STAFF_ROLES as readonly string[]).includes(value)) {
    return value as StaffRole;
  }
  return null;
}
