/**
 * Staging finance fixture from the 5 December 2026 sign-off.
 * Independent of catalogue prices. Product cost stays in place when a
 * merchandise refund does not reverse stock.
 */

export type ChannelSale = {
  id: string;
  channel: "website" | "retail";
  merchandiseExTaxPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  productCostPaise: number;
  fulfilmentPaise: number;
  outerPackPaise: number;
  gatewayFeePaise: number;
  refundMerchandisePaise: number;
  refundTaxPaise: number;
  capturedPaise: number;
  paid: boolean;
};

export type SaleSummary = {
  netMerchandiseSalesPaise: number;
  grossMarginPaise: number;
  contributionBeforeMarketingPaise: number;
  paidOrders: number;
  paidAovPaise: number | null;
};

export function netMerchandise(sale: ChannelSale): number {
  return sale.merchandiseExTaxPaise - sale.discountPaise - sale.refundMerchandisePaise;
}

export function grossMargin(sale: ChannelSale): number {
  return netMerchandise(sale) - sale.productCostPaise;
}

export function contributionBeforeMarketing(sale: ChannelSale): number {
  return (
    grossMargin(sale) +
    sale.shippingPaise -
    sale.fulfilmentPaise -
    sale.outerPackPaise -
    sale.gatewayFeePaise
  );
}

export function summarize(sales: ChannelSale[]): SaleSummary {
  const paid = sales.filter((sale) => sale.paid);
  const originalPaidMerchandise = paid.reduce(
    (sum, sale) => sum + (sale.merchandiseExTaxPaise - sale.discountPaise),
    0,
  );
  return {
    netMerchandiseSalesPaise: sales.reduce((sum, sale) => sum + netMerchandise(sale), 0),
    grossMarginPaise: sales.reduce((sum, sale) => sum + grossMargin(sale), 0),
    contributionBeforeMarketingPaise: sales.reduce(
      (sum, sale) => sum + contributionBeforeMarketing(sale),
      0,
    ),
    paidOrders: paid.length,
    paidAovPaise: paid.length === 0 ? null : originalPaidMerchandise / paid.length,
  };
}

const websiteDay1: ChannelSale = {
  id: "WEB-DAY1",
  channel: "website",
  merchandiseExTaxPaise: 20_000,
  discountPaise: 2_000,
  shippingPaise: 1_000,
  taxPaise: 900,
  productCostPaise: 8_000,
  fulfilmentPaise: 2_500,
  outerPackPaise: 500,
  gatewayFeePaise: 400,
  refundMerchandisePaise: 0,
  refundTaxPaise: 0,
  capturedPaise: 19_900,
  paid: true,
};

const websiteAfterRefund: ChannelSale = {
  ...websiteDay1,
  id: "WEB-BOTH-DAYS",
  refundMerchandisePaise: 9_000,
  refundTaxPaise: 450,
};

const retailInvoice: ChannelSale = {
  id: "RET-DAY1",
  channel: "retail",
  merchandiseExTaxPaise: 10_000,
  discountPaise: 0,
  shippingPaise: 0,
  taxPaise: 500,
  productCostPaise: 3_500,
  fulfilmentPaise: 0,
  outerPackPaise: 0,
  gatewayFeePaise: 0,
  refundMerchandisePaise: 0,
  refundTaxPaise: 0,
  capturedPaise: 0,
  paid: true,
};

/** Gateway payout is captures minus refunds minus fees. Retail invoices are excluded. */
export function gatewayPayoutPaise(sales: ChannelSale[]): number {
  return sales.reduce(
    (sum, sale) =>
      sum + sale.capturedPaise - sale.refundMerchandisePaise - sale.refundTaxPaise - sale.gatewayFeePaise,
    0,
  );
}

export type StagingPeriod = "day-1" | "both-days";

export type StagingReport = {
  name: "contribution";
  filters: { period: StagingPeriod; channels: Array<"website" | "retail"> };
  period: StagingPeriod;
  basis: string;
  freshness: string;
  coverage: { costsComplete: boolean; missingFeeds: string[] };
  website: SaleSummary;
  allChannels: SaleSummary;
  payoutPaise: number | null;
  contributing: Array<{
    id: string;
    channel: "website" | "retail";
    netMerchandiseSalesPaise: number;
    productCostPaise: number;
    note: string;
  }>;
};

export function stagingReport(period: StagingPeriod): StagingReport {
  const website = period === "day-1" ? websiteDay1 : websiteAfterRefund;
  const sales = [website, retailInvoice];
  return {
    name: "contribution",
    filters: { period, channels: ["website", "retail"] },
    period,
    basis:
      "Net merchandise sales are ex-tax selling value after merchandise discounts and credits. Website sales recognise on verified capture. The retail invoice recognises on approval, and its later collection would record cash only. Gross margin deducts product cost with no cost reversal on the sample refund. Contribution adds shipping and deducts fulfilment, outer pack, and gateway fee.",
    freshness: "Staging fixture, independent of catalogue prices. Not a live feed.",
    coverage: {
      costsComplete: true,
      missingFeeds: ["Live payment gateway", "Bank statement"],
    },
    website: summarize([website]),
    allChannels: summarize(sales),
    payoutPaise: period === "both-days" ? gatewayPayoutPaise([websiteAfterRefund]) : null,
    contributing: sales.map((sale) => ({
      id: sale.id,
      channel: sale.channel,
      netMerchandiseSalesPaise: netMerchandise(sale),
      productCostPaise: sale.productCostPaise,
      note:
        sale.channel === "website"
          ? period === "day-1"
            ? "Two staging podis, ₹20 discount, captured with tax and shipping."
            : "Same web sale after a ₹90 merchandise and ₹4.50 tax refund. Stock and product cost stay."
          : "One retail test pack invoiced at ₹100 ex-tax. Not part of the gateway payout.",
    })),
  };
}
