import { catalogue } from "@/lib/catalogue";
import { errorJson } from "@/lib/http";
import { readStaffRole } from "@/lib/roles";

export function GET(request: Request) {
  const role = readStaffRole(request);
  if (role !== "owner" && role !== "finance") {
    return errorJson(403, "forbidden", "Trade rates are limited to the owner and finance.");
  }
  return Response.json({
    products: catalogue.map((item) => ({
      sku: item.sku,
      slug: item.slug,
      name: item.name,
      category: item.category,
      mrpPaise: item.mrpPaise,
      sellingPricePaise: item.sellingPricePaise,
      tradeRatePaise: item.tradeRatePaise,
      publishState: item.publishState,
    })),
  });
}
