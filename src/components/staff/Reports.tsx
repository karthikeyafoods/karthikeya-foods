"use client";
import { useState } from "react";
import { act, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, text, toPaise, useCan, useStaffData, when } from "./kit";

type Name = "sales" | "sku" | "cash" | "pnl" | "growth";
type Totals = Record<string, number | null>;
type Report = {
  name: Name;
  title: string;
  basis: string;
  period: { from: string; to: string };
  freshness: { generatedAt: string; latestOrderAt: string | null; latestLedgerAt: string | null; latestPayoutDate: string | null };
  coverage: { costsComplete?: boolean; gaps?: string[]; missingFeeds: string[] };
  values: Record<string, unknown>;
  records?: Array<Record<string, unknown>>;
};

const TABS: Array<{ name: Name; label: string; full: boolean }> = [
  { name: "sales", label: "Sales and contribution", full: false },
  { name: "sku", label: "By SKU", full: true },
  { name: "cash", label: "Cash and payouts", full: true },
  { name: "pnl", label: "Profit and loss", full: true },
  { name: "growth", label: "Customers and campaigns", full: false },
];

/** Sales measures, and which record field makes up each one. */
const MEASURES: Array<{ key: string; label: string; field?: string; money?: boolean }> = [
  { key: "netMerchandiseSalesPaise", label: "Net merchandise sales", field: "netSalesPaise", money: true },
  { key: "paidOrders", label: "Paid orders" },
  { key: "paidAovPaise", label: "Paid AOV", money: true },
  { key: "productCostPaise", label: "Product cost", field: "productCostPaise", money: true },
  { key: "grossMarginPaise", label: "Gross margin", money: true },
  { key: "shippingRevenuePaise", label: "Delivery revenue", field: "shippingPaise", money: true },
  { key: "courierCostPaise", label: "Courier", field: "courierPaise", money: true },
  { key: "packagingCostPaise", label: "Packing", field: "packagingPaise", money: true },
  { key: "gatewayFeesPaise", label: "Gateway fees", field: "gatewayFeesPaise", money: true },
  { key: "contributionBeforeMarketingPaise", label: "Contribution before marketing", money: true },
];

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const fmt = (value: unknown, money = true) => (value == null ? "—" : money ? rupees(value as number) : String(value));

export function Reports() {
  const can = useCan();
  const full = can("reports.full");
  const [name, setName] = useState<Name>("sales");
  const [filters, setFilters] = useState(() => ({ from: `${today().slice(0, 8)}01`, to: today(), channel: "", sku: "", campaign: "" }));
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const report = useStaffData<Report>(`/api/admin/reports/${name}?${query}`);
  const [drill, setDrill] = useState<{ field: string; channel: string | null; label: string } | null>(null);

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Reports</h1>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Reports">
        {TABS.filter((tab) => full || !tab.full).map((tab) => (
          <button
            key={tab.name}
            type="button"
            role="tab"
            aria-selected={name === tab.name}
            className={`btn !px-3 !py-1.5 text-sm ${name === tab.name ? "btn-primary" : "btn-secondary"}`}
            onClick={() => {
              setName(tab.name);
              setDrill(null);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <form
        className="grid gap-3 sm:grid-cols-6 sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setFilters({ from: text(form, "from"), to: text(form, "to"), channel: text(form, "channel"), sku: text(form, "sku").toUpperCase(), campaign: text(form, "campaign") });
          setDrill(null);
        }}
      >
        <Field label="From (IST)">
          <input className="field" type="date" name="from" defaultValue={filters.from} required />
        </Field>
        <Field label="To (IST)">
          <input className="field" type="date" name="to" defaultValue={filters.to} required />
        </Field>
        <Field label="Channel">
          <select className="field" name="channel" defaultValue={filters.channel}>
            <option value="">All</option>
            {["website", "phone", "whatsapp", "retail", "wholesale"].map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </select>
        </Field>
        <Field label="SKU">
          <input className="field uppercase" name="sku" defaultValue={filters.sku} />
        </Field>
        <Field label="Campaign">
          <input className="field" name="campaign" defaultValue={filters.campaign} />
        </Field>
        <button type="submit" className="btn btn-primary !py-2.5">
          Apply
        </button>
      </form>
      <Loading state={report} />
      {report.data ? (
        <>
          <ReportHeader report={report.data} csv={full ? `/api/admin/reports/${name}?${query}&format=csv` : null} />
          {name === "sales" ? <SalesView report={report.data} full={full} onDrill={setDrill} /> : null}
          {name === "sku" ? <SkuView report={report.data} /> : null}
          {name === "cash" ? <CashView report={report.data} /> : null}
          {name === "pnl" ? <PnlView report={report.data} /> : null}
          {name === "growth" ? <GrowthView report={report.data} onSpend={report.reload} /> : null}
          {drill && report.data.records ? <DrillTable records={report.data.records} drill={drill} onClose={() => setDrill(null)} /> : null}
        </>
      ) : null}
    </div>
  );
}

function ReportHeader({ report, csv }: { report: Report; csv: string | null }) {
  const { freshness, coverage } = report;
  return (
    <div className="grid gap-2 text-sm">
      <p className="text-ink-soft">
        {report.period.from} to {report.period.to} · refreshed {when(freshness.generatedAt)} · latest order {when(freshness.latestOrderAt)} · latest payout {freshness.latestPayoutDate ?? "none yet"}
        {csv ? (
          <>
            {" · "}
            <a href={csv}>Download CSV</a>
          </>
        ) : null}
      </p>
      {coverage.costsComplete === false && coverage.gaps?.length ? (
        <Notice tone="error">
          Costs are incomplete, so margin and contribution are overstated:
          <span className="mt-1 block text-xs">{coverage.gaps.slice(0, 8).join(" · ")}{coverage.gaps.length > 8 ? ` · and ${coverage.gaps.length - 8} more` : ""}</span>
        </Notice>
      ) : coverage.costsComplete ? (
        <p>
          <Pill tone="good">costs complete</Pill>
        </p>
      ) : null}
      {coverage.gaps?.length && coverage.costsComplete !== false ? <Notice>{coverage.gaps.join(" · ")}</Notice> : null}
      {coverage.missingFeeds.length ? <Notice>Missing feeds: {coverage.missingFeeds.join(" ")}</Notice> : null}
      <details className="text-xs text-ink-soft">
        <summary className="cursor-pointer">How these figures are counted</summary>
        <p className="mt-1">{report.basis}</p>
      </details>
    </div>
  );
}

function SalesView({ report, full, onDrill }: { report: Report; full: boolean; onDrill: (drill: { field: string; channel: string | null; label: string }) => void }) {
  const total = report.values.total as Totals;
  const byChannel = report.values.byChannel as Record<string, Totals>;
  const shown = MEASURES.filter((measure) => measure.key in total);
  const tile = (measure: (typeof MEASURES)[number], value: unknown, channel: string | null) =>
    full && measure.field ? (
      <button type="button" className="text-left underline decoration-dotted underline-offset-4" onClick={() => onDrill({ field: measure.field!, channel, label: `${measure.label}${channel ? ` · ${channel}` : ""}` })}>
        {fmt(value, measure.money ?? false)}
      </button>
    ) : (
      fmt(value, measure.money ?? false)
    );
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {shown.map((measure) => (
          <li key={measure.key} className="rounded-xl border border-line bg-white/60 p-3">
            <span className="block text-xs text-ink-soft">{measure.label}</span>
            <span className="block text-xl tabular-nums text-burgundy">{tile(measure, total[measure.key], null)}</span>
          </li>
        ))}
      </ul>
      <Panel title="By channel">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-right text-sm">
            <thead className="border-b border-line text-ink-soft">
              <tr>
                <th className="py-2 text-left">Channel</th>
                {shown.map((measure) => (
                  <th key={measure.key} className="px-2 font-normal">
                    {measure.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(byChannel).map(([channel, totals]) => (
                <tr key={channel} className="border-b border-line/60">
                  <td className="py-2 text-left capitalize">{channel}</td>
                  {shown.map((measure) => (
                    <td key={measure.key} className="px-2 tabular-nums">
                      {tile(measure, totals[measure.key], channel)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {full ? <p className="mt-2 text-xs text-ink-soft">Select an amount to see the orders, refunds and returns behind it.</p> : null}
      </Panel>
    </>
  );
}

function DrillTable({ records, drill, onClose }: { records: Array<Record<string, unknown>>; drill: { field: string; channel: string | null; label: string }; onClose: () => void }) {
  const rows = records.filter((record) => Number(record[drill.field] ?? 0) !== 0 && (!drill.channel || record.channel === drill.channel));
  const sum = rows.reduce((acc, record) => acc + Number(record[drill.field]), 0);
  return (
    <Panel
      title={`${drill.label}: ${rupees(sum)}`}
      actions={
        <button type="button" className="text-sm underline" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="border-b border-line text-ink-soft">
            <tr>
              <th className="py-2 pr-3">Date</th>
              <th className="pr-3">Type</th>
              <th className="pr-3">Order</th>
              <th className="pr-3">SKU</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((record, index) => (
              <tr key={index} className="border-b border-line/60">
                <td className="py-1.5 pr-3">{String(record.date)}</td>
                <td className="pr-3">{String(record.type)}</td>
                <td className="pr-3">
                  <a href={`/staff/orders/${record.order}`} className="font-mono">
                    {String(record.order)}
                  </a>
                </td>
                <td className="pr-3 font-mono">{record.sku ? String(record.sku) : "order"}</td>
                <td className="text-right tabular-nums">{rupees(Number(record[drill.field]))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function SkuView({ report }: { report: Report }) {
  const rows = (report.values.rows ?? []) as Array<Record<string, number | string | boolean | null>>;
  return (
    <Panel title="By SKU">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-right text-sm">
          <thead className="border-b border-line text-ink-soft">
            <tr>
              <th className="py-2 text-left">SKU</th>
              <th className="px-2 font-normal">Units</th>
              <th className="px-2 font-normal">Net sales</th>
              <th className="px-2 font-normal">Product cost</th>
              <th className="px-2 font-normal">Gross margin</th>
              <th className="px-2 font-normal">Margin</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={String(row.sku)} className="border-b border-line/60">
                <td className="py-2 text-left font-mono">
                  {String(row.sku)} {row.costComplete ? null : <Pill tone="bad">cost missing</Pill>}
                </td>
                <td className="px-2 tabular-nums">{String(row.units)}</td>
                <td className="px-2 tabular-nums">{rupees(row.netMerchandiseSalesPaise as number)}</td>
                <td className="px-2 tabular-nums">{rupees(row.productCostPaise as number)}</td>
                <td className="px-2 tabular-nums">{rupees(row.grossMarginPaise as number)}</td>
                <td className="px-2 tabular-nums">{row.marginPercent == null ? "—" : `${row.marginPercent}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

const CASH: Array<[string, string]> = [
  ["collectedCashPaise", "Collected cash"],
  ["completedRefundsPaise", "Completed refunds"],
  ["gatewayFeesPaise", "Gateway fees"],
  ["payoutsPaise", "Gateway payouts"],
  ["bankReceiptsPaise", "Bank receipts"],
  ["unsettledGatewayBalancePaise", "Held by gateway (at end date)"],
  ["openTradeInvoicesPaise", "Open trade invoices (at end date)"],
  ["unmatchedDepositsPaise", "Deposits not matched"],
  ["marketingSpendPaise", "Marketing spend"],
  ["otherExpensesPaise", "Other expenses"],
  ["supplierPaymentsPaise", "Paid to suppliers"],
];

const EXPENSE_NAMES: Record<string, string> = {
  rent: "Rent",
  salaries: "Salaries and wages",
  utilities: "Power, gas and water",
  transport: "Transport and fuel",
  repairs: "Repairs and maintenance",
  professional_fees: "Professional fees",
  licences: "Licences, registrations and fees",
  bank_charges: "Bank charges",
  office: "Office, phone and internet",
  software: "Software and subscriptions",
  other: "Other",
};

function PnlView({ report }: { report: Report }) {
  const values = report.values as Record<string, number> & { expensesByCategory: Record<string, number> };
  const row = (title: string, value: number, sign: "+" | "−" | "=", strong = false) => (
    <tr key={title} className={`border-b border-line/60 ${strong ? "font-semibold" : ""}`}>
      <td className="py-1.5 pr-3">
        <span className="inline-block w-5 text-ink-soft">{sign}</span>
        {title}
      </td>
      <td className="text-right tabular-nums">{rupees(value)}</td>
    </tr>
  );
  return (
    <Panel title="Profit and loss">
      <table className="w-full max-w-xl text-sm">
        <tbody>
          {row("Net sales (excluding GST)", values.netMerchandiseSalesPaise, "+")}
          {row("Product cost", values.productCostPaise, "−")}
          {row("Gross margin", values.grossMarginPaise, "=", true)}
          {row("Delivery charged", values.shippingRevenuePaise, "+")}
          {row("Courier", values.courierCostPaise, "−")}
          {row("Packing", values.packagingCostPaise, "−")}
          {row("Gateway fees", values.gatewayFeesPaise, "−")}
          {row("Contribution", values.contributionBeforeMarketingPaise, "=", true)}
          {row("Marketing", values.marketingSpendPaise, "−")}
          {Object.entries(values.expensesByCategory).map(([key, value]) => row(EXPENSE_NAMES[key] ?? label(key), value, "−"))}
          {row("Operating result", values.operatingResultPaise, "=", true)}
        </tbody>
      </table>
    </Panel>
  );
}

function CashView({ report }: { report: Report }) {
  const values = report.values as Record<string, number>;
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {CASH.map(([key, title]) => (
          <li key={key} className="rounded-xl border border-line bg-white/60 p-3">
            <span className="block text-xs text-ink-soft">{title}</span>
            <span className="block text-xl tabular-nums text-burgundy">{rupees(values[key])}</span>
          </li>
        ))}
      </ul>
      <Panel title="Ledger entries in the period">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="border-b border-line text-ink-soft">
              <tr>
                <th className="py-2 pr-3">Date</th>
                <th className="pr-3">Kind</th>
                <th className="pr-3">Reference</th>
                <th className="pr-3">Payout</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {(report.records ?? []).map((record, index) => (
                <tr key={index} className="border-b border-line/60">
                  <td className="py-1.5 pr-3">{String(record.date)}</td>
                  <td className="pr-3">{label(String(record.kind))}</td>
                  <td className="pr-3 font-mono text-xs">{String(record.reference)}</td>
                  <td className="pr-3 font-mono text-xs">{record.payout ? String(record.payout) : ""}</td>
                  <td className="text-right tabular-nums">{rupees(record.amountPaise as number)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function GrowthView({ report, onSpend }: { report: Report; onSpend: () => void }) {
  const can = useCan();
  const values = report.values as Record<string, unknown>;
  const campaigns = (values.campaigns ?? []) as Array<{ campaign: string; attributableNetSalesPaise: number; spendPaise: number; orders: number }>;
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ["Paid orders", fmt(values.paidOrders, false)],
          ["Customers", fmt(values.customers, false)],
          ["Repeat buyers", fmt(values.repeatBuyers, false)],
          ["Attributed to campaigns", values.attributionCoveragePercent == null ? "—" : `${values.attributionCoveragePercent}%`],
          ["Marketing spend", fmt(values.marketingSpendPaise)],
        ].map(([title, value]) => (
          <li key={title} className="rounded-xl border border-line bg-white/60 p-3">
            <span className="block text-xs text-ink-soft">{title}</span>
            <span className="block text-xl tabular-nums text-burgundy">{value}</span>
          </li>
        ))}
      </ul>
      <Panel title="Campaigns">
        {campaigns.length === 0 ? <p className="text-sm text-ink-soft">No campaign sales or spend in this period.</p> : null}
        <ul className="grid gap-1 text-sm">
          {campaigns.map((row) => (
            <li key={row.campaign}>
              <strong>{row.campaign}</strong>: {row.orders} orders, {rupees(row.attributableNetSalesPaise)} net sales, {rupees(row.spendPaise)} spend
              {row.spendPaise > 0 ? ` (${(row.attributableNetSalesPaise / row.spendPaise).toFixed(1)}× return)` : ""}
            </li>
          ))}
        </ul>
      </Panel>
      {can("marketing.spend") ? (
        <Panel title="Record campaign spend">
          <StaffForm
            submitLabel="Save spend"
            className="sm:grid-cols-4 sm:items-end"
            onSubmit={async (form) => {
              const amount = toPaise(form.get("amount"));
              if (!amount || Number.isNaN(amount)) return "Enter the amount in rupees.";
              const result = await act("/api/admin/finance/spend", { campaignId: text(form, "campaign"), effectiveDate: text(form, "date"), amountPaise: amount, reference: text(form, "reference") });
              if (result.ok) onSpend();
              return result;
            }}
          >
            <Field label="Campaign tag">
              <input className="field" name="campaign" required />
            </Field>
            <Field label="Date">
              <input className="field" type="date" name="date" defaultValue={today()} required />
            </Field>
            <Field label="Amount (₹)">
              <input className="field" name="amount" inputMode="decimal" required />
            </Field>
            <Field label="Invoice reference" hint="Optional">
              <input className="field" name="reference" />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}
    </>
  );
}
