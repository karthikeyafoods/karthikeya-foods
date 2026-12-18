import { requireStaff } from "@/lib/auth/request";
import { heldBills, myCounters, myShift } from "@/lib/store/pos";

/** The cashier's open shift (if any), the counters they may open, and held bills. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "pos.bill");
  if (!auth.ok) return auth.response;
  const [shift, counters, held] = await Promise.all([myShift(auth.db, auth.staff), myCounters(auth.db, auth.staff), heldBills(auth.db, auth.staff)]);
  return Response.json(
    {
      shift: shift && {
        id: shift.shift.id,
        openedAt: shift.shift.openedAt,
        openingCashPaise: shift.shift.openingCashPaise,
        location: { id: shift.location.id, code: shift.location.code, name: shift.location.name },
        counter: { code: shift.counter.code, name: shift.counter.name },
      },
      counters,
      held,
      canDiscount: auth.staff.permissions.includes("pos.discount"),
      canManage: auth.staff.permissions.includes("pos.manage"),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
