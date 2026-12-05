import { desc } from "drizzle-orm";
import { requireStaff } from "@/lib/auth/request";
import { orders } from "@/lib/db/schema";

/** Recent orders from every channel, newest first. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "orders.view");
  if (!auth.ok) return auth.response;
  const rows = await auth.db.select().from(orders).orderBy(desc(orders.createdAt)).limit(200);
  return Response.json(
    {
      orders: rows.map((order) => ({
        reference: order.reference,
        channel: order.channel,
        placedAt: order.createdAt.toISOString(),
        contactName: order.contactName,
        shipPin: order.shipPin,
        paymentStatus: order.paymentStatus,
        fulfilmentStatus: order.fulfilmentStatus,
        refundStatus: order.refundStatus,
        grandTotalPaise: order.grandTotalPaise,
        holdExpiresAt: order.holdExpiresAt?.toISOString() ?? null,
        reviewReason: order.reviewReason,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
