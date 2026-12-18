"use client";
/**
 * Retailers and distributors: accounts, credit, private trade prices,
 * trade invoices, collections and statements. Trade prices never appear
 * on the website.
 */
import { useState } from "react";
import { act, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, text, toPaise, useCan, useStaffData } from "./kit";

type Account = { code: string; name: string; kind: "retailer" | "distributor"; gstin: string | null; phone: string | null; creditLimitPaise: number | null; paymentTermsDays: number | null; active: boolean; outstandingPaise: number };
type Price = { sku: string; name: string; mrpPaise: number | null; retailerPaise: number | null; distributorPaise: number | null; taxRateBasisPoints: number | null };
type Statement = {
  account: { name: string; creditLimitPaise: number | null; paymentTermsDays: number | null };
  lines: Array<{ date: string; kind: string; order: string; amountPaise: number; balancePaise: number; memo: string | null }>;
  balancePaise: number;
  availableCreditPaise: number;
  overdue: Array<{ order: string; dueOn: string; owedPaise: number }>;
};

export function Wholesale() {
  const can = useCan();
  const accounts = useStaffData<{ accounts: Account[] }>("/api/admin/trade-accounts");
  const prices = useStaffData<{ prices: Price[] }>("/api/admin/trade-prices");
  const [statementFor, setStatementFor] = useState<string | null>(null);
  const [lines, setLines] = useState(1);
  const [done, setDone] = useState<string | null>(null);
  const active = (accounts.data?.accounts ?? []).filter((row) => row.active);

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Retailers and wholesale</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">Trade prices are private and never shown on the website. A trade invoice takes packs from main stock and is counted as income once; payments reduce what the account owes.</p>
      </div>

      <Panel title="Accounts">
        <Loading state={accounts} />
        {accounts.data?.accounts.length === 0 ? <p className="text-sm text-ink-soft">No retailers or distributors yet.</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="text-left text-ink-soft">
                <th className="py-1">Account</th>
                <th>Type</th>
                <th className="text-right">Credit limit</th>
                <th className="text-right">Owes</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {accounts.data?.accounts.map((row) => (
                <tr key={row.code} className="border-t border-line">
                  <td className="py-1.5">
                    <strong>{row.name}</strong> <span className="text-xs text-ink-soft">{row.code}</span> {row.active ? null : <Pill>inactive</Pill>}
                  </td>
                  <td>{row.kind}</td>
                  <td className="text-right">{row.creditLimitPaise == null ? "No credit" : rupees(row.creditLimitPaise)}</td>
                  <td className="text-right">
                    {rupees(row.outstandingPaise)} {row.creditLimitPaise != null && row.outstandingPaise > row.creditLimitPaise * 0.9 ? <Pill tone="warn">near limit</Pill> : null}
                  </td>
                  <td className="text-right">
                    <button type="button" className="text-burgundy underline" onClick={() => setStatementFor(statementFor === row.code ? null : row.code)}>
                      {statementFor === row.code ? "Hide statement" : "Statement"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {statementFor ? <TradeStatement code={statementFor} /> : null}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold">Add a retailer or distributor</summary>
          <StaffForm
            className="mt-3"
            submitLabel="Add account"
            onSubmit={async (form) => {
              const limit = toPaise(form.get("limit"));
              if (Number.isNaN(limit)) return "Credit limit is rupees, or empty for no credit.";
              const terms = text(form, "terms");
              const result = await act("/api/admin/trade-accounts", { code: text(form, "code"), name: text(form, "name"), kind: text(form, "kind"), gstin: text(form, "gstin") || null, phone: text(form, "phone") || null, address: text(form, "address") || null, creditLimitPaise: limit, paymentTermsDays: terms ? Number(terms) : null });
              if (result.ok) accounts.reload();
              return result;
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Code">
                <input name="code" className="field" required pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,29}" />
              </Field>
              <Field label="Name">
                <input name="name" className="field" required />
              </Field>
              <Field label="Type">
                <select name="kind" className="field">
                  <option value="retailer">Retailer</option>
                  <option value="distributor">Distributor</option>
                </select>
              </Field>
              <Field label="GSTIN (optional)">
                <input name="gstin" className="field" maxLength={15} />
              </Field>
              <Field label="Mobile">
                <input name="phone" className="field" inputMode="tel" />
              </Field>
              <Field label="Address">
                <input name="address" className="field" />
              </Field>
              <Field label="Credit limit (₹)" hint="Empty = no credit.">
                <input name="limit" className="field" inputMode="decimal" />
              </Field>
              <Field label="Payment terms (days)">
                <input name="terms" className="field" type="number" min={0} max={365} />
              </Field>
            </div>
          </StaffForm>
        </details>
      </Panel>

      <Panel title="Trade price list (private)">
        <Loading state={prices} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="text-left text-ink-soft">
                <th className="py-1">Pack</th>
                <th className="text-right">MRP</th>
                <th className="text-right">Retailer</th>
                <th className="text-right">Distributor</th>
              </tr>
            </thead>
            <tbody>
              {prices.data?.prices.map((row) => (
                <tr key={row.sku} className="border-t border-line">
                  <td className="py-1.5">
                    {row.name} <span className="text-xs text-ink-soft">{row.sku}</span>
                  </td>
                  <td className="text-right">{rupees(row.mrpPaise)}</td>
                  <td className="text-right">{row.retailerPaise == null ? <span className="text-ink-soft">not set</span> : rupees(row.retailerPaise)}</td>
                  <td className="text-right">{row.distributorPaise == null ? <span className="text-ink-soft">not set</span> : rupees(row.distributorPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-ink-soft">Trade prices are set with each pack&apos;s price under Products (and published there). Prices include GST.</p>
      </Panel>

      <Panel title="Raise a trade invoice">
        {active.length === 0 ? (
          <Notice>Add an account with a credit limit first.</Notice>
        ) : (
          <StaffForm
            submitLabel="Raise invoice"
            onSubmit={async (form) => {
              setDone(null);
              const rows = Array.from({ length: lines }, (_, index) => ({ sku: text(form, `s${index}`), quantity: Number(text(form, `q${index}`)) })).filter((row) => row.sku && row.quantity);
              const result = await act("/api/admin/trade-orders", { accountCode: text(form, "account"), clientReference: text(form, "reference"), lines: rows, note: text(form, "note") || undefined });
              if (result.ok) {
                setDone(`Invoice ${String(result.data.reference)} for ${rupees(result.data.totalPaise as number)}${result.data.replayed ? " (already raised for this reference)" : ""}.`);
                setLines(1);
                accounts.reload();
              }
              return result;
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Account">
                <select name="account" className="field" required>
                  {active.map((row) => (
                    <option key={row.code} value={row.code}>
                      {row.name} ({row.kind})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Their PO number or your reference" hint="Raising again with the same reference returns the same invoice.">
                <input name="reference" className="field" required pattern="[A-Za-z0-9_.\/:\-]{3,60}" />
              </Field>
              <Field label="Note (optional)">
                <input name="note" className="field" />
              </Field>
            </div>
            {Array.from({ length: lines }, (_, index) => (
              <div key={index} className="grid grid-cols-[1fr_7rem] gap-2">
                <select name={`s${index}`} className="field" aria-label={`Pack ${index + 1}`} defaultValue="">
                  <option value="">Choose a pack</option>
                  {(prices.data?.prices ?? []).map((row) => (
                    <option key={row.sku} value={row.sku}>
                      {row.name} ({row.sku})
                    </option>
                  ))}
                </select>
                <input name={`q${index}`} className="field" type="number" min={1} placeholder="Packs" aria-label={`Packs ${index + 1}`} />
              </div>
            ))}
            <button type="button" className="justify-self-start text-sm text-burgundy underline" onClick={() => setLines((n) => Math.min(n + 1, 100))}>
              Add a line
            </button>
            {done ? <Notice tone="ok">{done}</Notice> : null}
          </StaffForm>
        )}
        {can("finance.manage") ? <p className="mt-3 text-sm text-ink-soft">Record payments from retailers under Finance and accounting → collections, using the invoice number shown in the statement.</p> : null}
      </Panel>
    </div>
  );
}

function TradeStatement({ code }: { code: string }) {
  const state = useStaffData<Statement>(`/api/admin/trade-accounts/${code}/statement`);
  return (
    <div className="mt-3 rounded-xl border border-line bg-ivory-deep p-3 text-sm">
      <Loading state={state} />
      {state.data ? (
        <>
          <p className="font-semibold">
            {state.data.account.name}: owes {rupees(state.data.balancePaise)} · credit left {rupees(state.data.availableCreditPaise)}
          </p>
          {state.data.overdue.length ? <Notice tone="error">Overdue: {state.data.overdue.map((row) => `${row.order} (due ${row.dueOn}, ${rupees(row.owedPaise)})`).join(", ")}</Notice> : null}
          <table className="mt-2 w-full">
            <tbody>
              {state.data.lines.map((row, index) => (
                <tr key={index} className="border-t border-line">
                  <td className="py-1">{row.date}</td>
                  <td>{label(row.kind)}</td>
                  <td>{row.order}</td>
                  <td className="text-right">{rupees(row.amountPaise)}</td>
                  <td className="text-right font-semibold">{rupees(row.balancePaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}
