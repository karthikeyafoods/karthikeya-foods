import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/request";
import { errorJson } from "@/lib/http";
import { can } from "@/lib/roles";
import { stagingReport, type StagingPeriod } from "@/lib/reports";

export async function GET(request: Request, context: { params: Promise<{ name: string }> }) {
  const auth = await requireStaff(request, "reports.aggregate");
  if (!auth.ok) return auth.response;
  const { name } = await context.params;
  if (name !== "contribution") {
    return errorJson(404, "unknown_report", "Only the contribution report exists so far.");
  }
  const periodParam = new URL(request.url).searchParams.get("period");
  const period: StagingPeriod = periodParam === "both-days" ? "both-days" : "day-1";
  const report = stagingReport(period);
  if (!can(auth.staff.role, "reports.full")) {
    return Response.json({
      name: report.name,
      filters: report.filters,
      period: report.period,
      basis: report.basis,
      freshness: report.freshness,
      coverage: { costsComplete: report.coverage.costsComplete, missingFeeds: report.coverage.missingFeeds },
      values: {
        netMerchandiseSalesPaise: report.allChannels.netMerchandiseSalesPaise,
        paidOrders: report.allChannels.paidOrders,
        paidAovPaise: report.allChannels.paidAovPaise,
      },
    });
  }
  await audit(auth.db, { actor: auth.staff, action: "report.viewed", entityType: "report", entityId: name, after: { period } });
  return Response.json(report);
}
