import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { catalogueExportRows } from "@/lib/catalogue-admin";
import { toCsv } from "@/lib/csv";
import { can } from "@/lib/roles";

const PUBLIC_COLUMNS = [
  "slug", "category", "name", "nameTe", "vegType", "productState", "featured", "bestseller", "availableOnline", "availableInStore",
  "sku", "barcode", "weightGrams", "label", "hsnCode", "gstBp", "priceRevision", "pricePublished", "mrpPaise", "sellingPricePaise",
] as const;
const PRIVATE_COLUMNS = ["retailerPricePaise", "distributorPricePaise", "minimumPricePaise"] as const;
const TAIL = ["minStockAlert", "plannedPacks"] as const;

/**
 * Every pack with its newest text and price, as CSV. Retailer, distributor
 * and minimum prices only for people who may see them; unit cost only with
 * costs.view. Every export is audited.
 */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.export_prices");
  if (!auth.ok) return auth.response;
  const access = { privatePrices: can(auth.staff, "catalogue.view_private_prices"), costs: can(auth.staff, "costs.view") };
  const rows = await catalogueExportRows(auth.db, access);
  const columns = [...PUBLIC_COLUMNS, ...(access.privatePrices ? PRIVATE_COLUMNS : []), ...(access.costs ? ["unitCostPaise"] : []), ...TAIL];
  await audit(auth.db, { actor: auth.staff, action: "export.catalogue", entityType: "export", entityId: "catalogue", after: { rows: rows.length, ...access } });
  return new Response(toCsv(columns as string[], rows as Array<Record<string, unknown>>), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="catalogue.csv"',
      "cache-control": "no-store",
    },
  });
}
