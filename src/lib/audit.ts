import type { Db } from "./db";
import { auditEvents } from "./db/schema";
import type { StaffRole } from "./roles";

export type AuditInput = {
  actor?: { id: string; role?: StaffRole | null; roleKey?: string | null } | null;
  /** The store or location the action concerned. */
  locationId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  reversalOf?: number;
};

/** Append one audit row. Callers pass the transaction when the edit is transactional. */
export async function audit(db: Pick<Db, "insert">, input: AuditInput): Promise<void> {
  await db.insert(auditEvents).values({
    actorStaffId: input.actor?.id ?? null,
    actorRole: input.actor?.role ?? null,
    actorRoleKey: input.actor?.roleKey ?? null,
    locationId: input.locationId ?? null,
    action: input.action,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    reason: input.reason ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
    reversalOf: input.reversalOf ?? null,
  });
}
