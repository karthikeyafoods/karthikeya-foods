import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { catalogue } from "@/lib/catalogue";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.export_prices");
  if (!auth.ok) return auth.response;
  const lines = [
    "sku,mrp_paise,selling_price_paise,trade_rate_paise,publish_state",
    ...catalogue.map((item) =>
      [item.sku, item.mrpPaise ?? "", item.sellingPricePaise ?? "", item.tradeRatePaise ?? "", item.publishState].join(","),
    ),
  ];
  await audit(auth.db, { actor: auth.staff, action: "export.prices", entityType: "export", entityId: "prices" });
  return new Response(lines.join("\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="prices.csv"',
      "cache-control": "no-store",
    },
  });
}
