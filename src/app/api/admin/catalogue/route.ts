import { requireStaff } from "@/lib/auth/request";
import { catalogue } from "@/lib/catalogue";

export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.view_private_prices");
  if (!auth.ok) return auth.response;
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
