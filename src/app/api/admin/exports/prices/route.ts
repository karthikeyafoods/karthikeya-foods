import { catalogue } from "@/lib/catalogue";
import { errorJson } from "@/lib/http";
import { readStaffRole } from "@/lib/roles";

export function GET(request: Request) {
  const role = readStaffRole(request);
  if (role !== "owner" && role !== "finance") {
    return errorJson(403, "forbidden", "Price exports are limited to the owner and finance.");
  }
  const lines = [
    "sku,mrp_paise,selling_price_paise,trade_rate_paise,publish_state",
    ...catalogue.map((item) =>
      [item.sku, item.mrpPaise ?? "", item.sellingPricePaise ?? "", item.tradeRatePaise ?? "", item.publishState].join(","),
    ),
  ];
  return new Response(lines.join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8" },
  });
}
