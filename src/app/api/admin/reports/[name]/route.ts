import { stagingReport, type StagingPeriod } from "@/lib/reports";
import { errorJson } from "@/lib/http";
import { readStaffRole } from "@/lib/roles";

export async function GET(request: Request, context: { params: Promise<{ name: string }> }) {
  const role = readStaffRole(request);
  if (!role) return errorJson(401, "unauthorized", "A staff role is required.");
  if (role === "fulfilment") {
    return errorJson(403, "forbidden", "Fulfilment does not receive finance reports.");
  }
  const { name } = await context.params;
  if (name !== "contribution") {
    return errorJson(404, "unknown_report", "This scaffold publishes the contribution report.");
  }
  const periodParam = new URL(request.url).searchParams.get("period");
  const period: StagingPeriod = periodParam === "both-days" ? "both-days" : "day-1";
  const report = stagingReport(period);
  if (role === "marketing") {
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
  return Response.json(report);
}
