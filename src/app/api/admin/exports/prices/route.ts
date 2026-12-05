import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { priceExportRows } from "@/lib/catalogue-store";

const COLUMNS = [
  "sku",
  "slug",
  "name",
  "publishState",
  "livePriceRevision",
  "mrpPaise",
  "sellingPricePaise",
  "tradeRatePaise",
  "draftPriceRevision",
  "draftMrpPaise",
  "draftSellingPricePaise",
  "draftTradeRatePaise",
] as const;

function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Owner and finance only: live and draft prices including trade rates. Every export is audited. */
export async function GET(request: Request) {
  const auth = await requireStaff(request, "catalogue.export_prices");
  if (!auth.ok) return auth.response;
  const rows = await priceExportRows(auth.db);
  const lines = [COLUMNS.join(","), ...rows.map((row) => COLUMNS.map((column) => csvCell(row[column])).join(","))];
  await audit(auth.db, { actor: auth.staff, action: "export.prices", entityType: "export", entityId: "prices", after: { rows: rows.length } });
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="prices.csv"',
      "cache-control": "no-store",
    },
  });
}
