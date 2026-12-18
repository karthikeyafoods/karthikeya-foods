import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { errorJson } from "@/lib/http";
import { can } from "@/lib/roles";
import { buildReport, readFilters, REPORTS, toCsv, type ReportName } from "@/lib/store/reports";

/** Figures marketing may see: totals only, no costs, margins or records. */
const AGGREGATE_FIELDS = ["netMerchandiseSalesPaise", "paidOrders", "paidAovPaise"] as const;

/**
 * GET /api/admin/reports/{sales|sku|cash|growth}?from=&to=&channel=&sku=&campaign=[&format=csv]
 * Returns filters, period, basis, freshness, coverage, values and contributing records.
 * CSV uses the same query and permissions, and every export is audited.
 */
export async function GET(request: Request, context: { params: Promise<{ name: string }> }) {
  const auth = await requireStaff(request, "reports.aggregate");
  if (!auth.ok) return auth.response;
  const name = (await context.params).name;
  if (!(name in REPORTS)) return errorJson(404, "unknown_report", `Reports: ${Object.keys(REPORTS).join(", ")}.`);
  const full = can(auth.staff, "reports.full");
  if (!full && (name === "cash" || name === "sku" || name === "pnl")) return errorJson(403, "forbidden", "Your role sees aggregate sales and campaign results only.");
  const params = new URL(request.url).searchParams;
  const filters = readFilters(params);
  if (typeof filters === "string") return errorJson(400, "invalid_fields", filters);
  const report = await buildReport(auth.db, name as ReportName, filters);

  if (params.get("format") === "csv") {
    if (!full) return errorJson(403, "forbidden", "Only finance and the owner export reports.");
    await audit(auth.db, { actor: auth.staff, action: "export.report", entityType: "report", entityId: name, after: { ...filters, rows: report.records.length } });
    return new Response(toCsv(report.records as Array<Record<string, unknown>>), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="kf-${name}-${filters.from}-to-${filters.to}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  if (full) return Response.json(report, { headers: { "cache-control": "no-store" } });

  // Marketing: aggregate figures without costs, margins or the records behind them.
  const values = report.values as Record<string, unknown>;
  const trim = (totals: unknown) => Object.fromEntries(AGGREGATE_FIELDS.map((key) => [key, (totals as Record<string, unknown>)[key]]));
  return Response.json(
    {
      name: report.name,
      title: report.title,
      filters: report.filters,
      period: report.period,
      basis: report.basis,
      freshness: report.freshness,
      coverage: { missingFeeds: report.coverage.missingFeeds },
      values:
        name === "sales"
          ? { total: trim(values.total), byChannel: Object.fromEntries(Object.entries(values.byChannel as Record<string, unknown>).map(([key, totals]) => [key, trim(totals)])) }
          : values,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
