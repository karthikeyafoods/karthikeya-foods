"use client";
import { useState } from "react";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, text, toPaise, useStaffData, when } from "./kit";

const SECTIONS = ["Payouts and bank", "Trade invoices", "Expenses", "Costs", "Discrepancies", "Ledger"] as const;
type Section = (typeof SECTIONS)[number];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export function Finance() {
  const [section, setSection] = useState<Section>("Payouts and bank");
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Finance</h1>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Finance">
        {SECTIONS.map((name) => (
          <button key={name} type="button" role="tab" aria-selected={section === name} className={`btn !px-3 !py-1.5 text-sm ${section === name ? "btn-primary" : "btn-secondary"}`} onClick={() => setSection(name)}>
            {name}
          </button>
        ))}
      </div>
      {section === "Payouts and bank" ? <Payouts /> : null}
      {section === "Trade invoices" ? <Invoices /> : null}
      {section === "Expenses" ? <Expenses /> : null}
      {section === "Costs" ? <Costs /> : null}
      {section === "Discrepancies" ? <Discrepancies /> : null}
      {section === "Ledger" ? <Ledger /> : null}
    </div>
  );
}

type Payout = { reference: string; effectiveDate: string; amountPaise: number; reversed: boolean; deposit: string | null };
type Deposit = { reference: string; effectiveDate: string; amountPaise: number; memo: string | null; payoutReference: string | null; reversed: boolean };
type Unsettled = { kind: string; reference: string; effectiveDate: string; amountPaise: number; order: string | null };

/** "capture, pay_123, 199" lines → payout lines in paise. */
function parseLines(raw: string): Array<{ type: string; providerId: string; amountPaise: number }> | string {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return "Add the payout's lines.";
  const out = [];
  for (const [index, line] of lines.entries()) {
    const [type, providerId, amount] = line.split(",").map((cell) => cell.trim());
    const paise = toPaise(amount ?? "");
    if (!["capture", "refund", "fee"].includes(type) || !providerId || paise == null || Number.isNaN(paise)) return `Line ${index + 1}: use type (capture, refund or fee), the gateway id, and the amount in rupees.`;
    out.push({ type, providerId, amountPaise: paise });
  }
  return out;
}

function Payouts() {
  const payouts = useStaffData<{ payouts: Payout[]; unsettled: Unsettled[] }>("/api/admin/finance/payouts");
  const deposits = useStaffData<{ deposits: Deposit[] }>("/api/admin/finance/deposits");
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const reload = () => {
    payouts.reload();
    deposits.reload();
  };
  const unsettledTotal = payouts.data?.unsettled.reduce((sum, row) => sum + row.amountPaise, 0) ?? 0;
  const freePayouts = (payouts.data?.payouts ?? []).filter((payout) => !payout.deposit && !payout.reversed);
  return (
    <div className="grid gap-5">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Panel title={`Held by the gateway: ${rupees(unsettledTotal)}`}>
        <Loading state={payouts} />
        {payouts.data?.unsettled.length ? (
          <ul className="grid gap-1 text-sm">
            {payouts.data.unsettled.map((row) => (
              <li key={row.reference}>
                {row.effectiveDate} · {label(row.kind)} <span className="font-mono text-xs">{row.reference.replace(/^(capture|refund):/, "")}</span> · {rupees(row.amountPaise)}
                {row.order ? (
                  <>
                    {" · "}
                    <a href={`/staff/orders/${row.order}`} className="font-mono">
                      {row.order}
                    </a>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        ) : payouts.data ? (
          <p className="text-sm text-ink-soft">Every capture and refund is in a payout.</p>
        ) : null}
      </Panel>

      <Panel title="Record a gateway payout">
        <StaffForm
          submitLabel="Save payout"
          className="sm:grid-cols-3"
          onSubmit={async (form) => {
            const lines = parseLines(text(form, "lines"));
            if (typeof lines === "string") return lines;
            const amount = toPaise(form.get("amount"));
            if (amount == null || Number.isNaN(amount)) return "Enter the payout amount in rupees.";
            const result = await act("/api/admin/finance/payouts", { reference: text(form, "reference"), effectiveDate: text(form, "date"), amountPaise: amount, lines });
            if (result.ok) {
              setNotice({ tone: "ok", text: "Payout saved and linked to its captures, refunds and fees." });
              reload();
            }
            return result;
          }}
        >
          <Field label="Settlement reference">
            <input className="field" name="reference" required />
          </Field>
          <Field label="Date paid out">
            <input className="field" type="date" name="date" defaultValue={today()} required />
          </Field>
          <Field label="Amount paid out (₹)">
            <input className="field" name="amount" inputMode="decimal" required />
          </Field>
          <div className="sm:col-span-3">
            <Field label="Lines from the settlement report" hint="One per line: capture, pay_ID, 199 · refund, rfnd_ID, 94.50 · fee, pay_ID, 4. They must add up to the amount paid out.">
              <textarea className="field min-h-28 font-mono text-sm" name="lines" required spellCheck={false} />
            </Field>
          </div>
        </StaffForm>
      </Panel>

      <Panel title="Payouts">
        {(payouts.data?.payouts ?? []).length === 0 ? <p className="text-sm text-ink-soft">No payouts recorded yet.</p> : null}
        <ul className="grid gap-2 text-sm">
          {payouts.data?.payouts.map((payout) => (
            <li key={payout.reference} className="rounded-lg border border-line p-2">
              <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" aria-expanded={open === payout.reference} onClick={() => setOpen(open === payout.reference ? null : payout.reference)}>
                <span className="font-mono">{payout.reference}</span> {payout.effectiveDate} · {rupees(payout.amountPaise)}
                {payout.reversed ? <Pill tone="bad">reversed</Pill> : payout.deposit ? <Pill tone="good">in bank {payout.deposit}</Pill> : <Pill tone="warn">no deposit matched</Pill>}
              </button>
              {open === payout.reference ? <PayoutDetail reference={payout.reference} /> : null}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Bank deposits">
        <StaffForm
          submitLabel="Add deposit"
          className="sm:grid-cols-4 sm:items-end"
          onSubmit={async (form) => {
            const amount = toPaise(form.get("amount"));
            if (!amount || Number.isNaN(amount)) return "Enter the amount in rupees.";
            const result = await act("/api/admin/finance/deposits", { reference: text(form, "reference"), effectiveDate: text(form, "date"), amountPaise: amount, memo: text(form, "memo") || undefined });
            if (result.ok) reload();
            return result;
          }}
        >
          <Field label="Bank reference (UTR)">
            <input className="field" name="reference" required />
          </Field>
          <Field label="Date">
            <input className="field" type="date" name="date" defaultValue={today()} required />
          </Field>
          <Field label="Amount (₹)">
            <input className="field" name="amount" inputMode="decimal" required />
          </Field>
          <Field label="Note">
            <input className="field" name="memo" />
          </Field>
        </StaffForm>
        <ul className="mt-4 grid gap-2 text-sm">
          {deposits.data?.deposits.map((deposit) => (
            <li key={deposit.reference} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
              <span className="font-mono">{deposit.reference}</span> {deposit.effectiveDate} · {rupees(deposit.amountPaise)}
              {deposit.reversed ? (
                <Pill tone="bad">reversed</Pill>
              ) : deposit.payoutReference ? (
                <>
                  <Pill tone="good">payout {deposit.payoutReference}</Pill>
                  <ActionButton
                    label="Unmatch"
                    run={async () => {
                      const reason = window.prompt("Why is this match wrong?");
                      if (!reason) return { ok: false, status: 0, message: "Give a reason to unmatch.", data: {} };
                      return act(`/api/admin/finance/deposits/${encodeURIComponent(deposit.reference)}/match`, { reason }, "DELETE");
                    }}
                    done={reload}
                  />
                </>
              ) : (
                <MatchControl
                  deposit={deposit}
                  payouts={freePayouts}
                  onDone={(result) => {
                    setNotice(result);
                    reload();
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function MatchControl({ deposit, payouts, onDone }: { deposit: Deposit; payouts: Payout[]; onDone: (notice: { tone: "ok" | "error"; text: string }) => void }) {
  const [choice, setChoice] = useState(() => payouts.find((payout) => payout.amountPaise === deposit.amountPaise)?.reference ?? "");
  if (!payouts.length) return <Pill tone="warn">no payout to match</Pill>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <select className="field !w-auto !py-1 text-sm" aria-label={`Payout for deposit ${deposit.reference}`} value={choice} onChange={(event) => setChoice(event.target.value)}>
        <option value="">Match to payout…</option>
        {payouts.map((payout) => (
          <option key={payout.reference} value={payout.reference}>
            {payout.reference} · {rupees(payout.amountPaise)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-secondary !px-3 !py-1 text-sm"
        disabled={!choice}
        onClick={async () => {
          const result = await act(`/api/admin/finance/deposits/${encodeURIComponent(deposit.reference)}/match`, { payoutReference: choice });
          onDone(result.ok ? { tone: "ok", text: `Deposit ${deposit.reference} matched to payout ${choice}.` } : { tone: "error", text: result.message ?? "Could not match." });
        }}
      >
        Match
      </button>
    </span>
  );
}

function PayoutDetail({ reference }: { reference: string }) {
  const detail = useStaffData<{ deposit: { reference: string; effectiveDate: string } | null; items: Array<{ kind: string; reference: string; amountPaise: number; order: string | null }> }>(
    `/api/admin/finance/payouts/${encodeURIComponent(reference)}`,
  );
  if (!detail.data) return <Loading state={detail} />;
  return (
    <div className="mt-2 border-t border-line pt-2">
      <p className="text-xs text-ink-soft">{detail.data.deposit ? `Arrived in the bank as ${detail.data.deposit.reference} on ${detail.data.deposit.effectiveDate}.` : "No bank deposit matched yet."}</p>
      <table className="mt-1 w-full text-left text-xs">
        <tbody>
          {detail.data.items.map((item) => (
            <tr key={item.reference}>
              <td className="py-0.5 pr-2">{label(item.kind)}</td>
              <td className="pr-2 font-mono">{item.reference.replace(/^(capture|refund|fee):/, "")}</td>
              <td className="pr-2">
                {item.order ? (
                  <a href={`/staff/orders/${item.order}`} className="font-mono">
                    {item.order}
                  </a>
                ) : null}
              </td>
              <td className="text-right tabular-nums">{rupees(item.amountPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Invoices() {
  const invoices = useStaffData<{ invoices: Array<{ reference: string; channel: string; customer: string | null; externalOrderId: string | null; invoicedOn: string; invoiced: number; collected: number; outstanding: number }> }>("/api/admin/finance/invoices");
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="grid gap-5">
      <p className="max-w-3xl text-sm text-ink-soft">Wholesale (credit) sales are posted as invoices when imported. Record each payment received here; it counts as cash, not as a new sale.</p>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Loading state={invoices} />
      {invoices.data?.invoices.length === 0 ? <Notice>No money owed on trade invoices.</Notice> : null}
      {invoices.data?.invoices.map((invoice) => (
        <Panel key={invoice.reference} title={`${invoice.customer ?? "Trade customer"} · ${rupees(invoice.outstanding)} owed`}>
          <p className="mb-3 text-sm">
            <a href={`/staff/orders/${invoice.reference}`} className="font-mono">
              {invoice.reference}
            </a>{" "}
            ({invoice.channel} {invoice.externalOrderId}) · invoiced {invoice.invoicedOn} · {rupees(invoice.invoiced)}, collected {rupees(invoice.collected)}
          </p>
          <StaffForm
            submitLabel="Record payment received"
            className="sm:grid-cols-3 sm:items-end"
            onSubmit={async (form) => {
              const amount = toPaise(form.get("amount"));
              if (!amount || Number.isNaN(amount)) return "Enter the amount in rupees.";
              const result = await act(`/api/admin/orders/${invoice.reference}/collections`, { amountPaise: amount, effectiveDate: text(form, "date"), receiptReference: text(form, "receipt") });
              if (result.ok) {
                setNotice(`Payment recorded on ${invoice.reference}.`);
                invoices.reload();
              }
              return result;
            }}
          >
            <Field label="Amount (₹)">
              <input className="field" name="amount" inputMode="decimal" defaultValue={(invoice.outstanding / 100).toFixed(2)} required />
            </Field>
            <Field label="Date received">
              <input className="field" type="date" name="date" defaultValue={today()} required />
            </Field>
            <Field label="Receipt or UTR reference">
              <input className="field" name="receipt" required />
            </Field>
          </StaffForm>
        </Panel>
      ))}
    </div>
  );
}

function Costs() {
  const costs = useStaffData<{ costs: Array<{ sku: string; version: number; unitCostPaise: number; effectiveFrom: string; by: string | null }> }>("/api/admin/finance/costs");
  const catalogue = useStaffData<{ products: Array<{ name: string | null; slug: string; packs: Array<{ sku: string }> }> }>("/api/admin/catalogue");
  const skus = (catalogue.data?.products ?? []).flatMap((product) => product.packs.map((pack) => ({ sku: pack.sku, name: product.name ?? product.slug })));
  const current = new Map<string, { unitCostPaise: number; effectiveFrom: string; version: number }>();
  for (const row of costs.data?.costs ?? []) if (!current.has(row.sku)) current.set(row.sku, row);
  return (
    <div className="grid gap-5">
      <Panel title="Record a unit cost">
        <p className="mb-3 text-sm text-ink-soft">Ingredients, jar and label for one pack. New orders take the cost in force on their date; earlier orders keep theirs. Private: owner and finance only.</p>
        <StaffForm
          submitLabel="Save cost"
          className="sm:grid-cols-3 sm:items-end"
          onSubmit={async (form) => {
            const cost = toPaise(form.get("cost"));
            if (cost == null || Number.isNaN(cost)) return "Enter the cost in rupees.";
            const result = await act("/api/admin/finance/costs", { sku: text(form, "sku"), unitCostPaise: cost, effectiveFrom: text(form, "from") });
            if (result.ok) costs.reload();
            return result;
          }}
        >
          <Field label="Pack">
            <select className="field" name="sku" required>
              <option value="">Choose…</option>
              {skus.map((item) => (
                <option key={item.sku} value={item.sku}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unit cost (₹)">
            <input className="field" name="cost" inputMode="decimal" required />
          </Field>
          <Field label="In force from">
            <input className="field" type="date" name="from" defaultValue={today()} required />
          </Field>
        </StaffForm>
      </Panel>
      <Panel title="Current costs">
        <Loading state={costs} />
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-ink-soft">
            <tr>
              <th className="py-2 pr-3">SKU</th>
              <th className="pr-3">Unit cost</th>
              <th className="pr-3">From</th>
              <th>Version</th>
            </tr>
          </thead>
          <tbody>
            {skus.map((item) => {
              const row = current.get(item.sku);
              return (
                <tr key={item.sku} className="border-b border-line/60">
                  <td className="py-1.5 pr-3 font-mono">{item.sku}</td>
                  <td className="pr-3">{row ? rupees(row.unitCostPaise) : <Pill tone="bad">missing</Pill>}</td>
                  <td className="pr-3">{row?.effectiveFrom ?? ""}</td>
                  <td>{row?.version ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

type Discrepancy = { id: string; subject: string; differencePaise: number; description: string; status: string; assignedTo: string | null; assignedName: string | null; createdByName: string | null; createdAt: string; resolution: string | null; resolvedByName: string | null };

function Discrepancies() {
  const list = useStaffData<{ discrepancies: Discrepancy[]; people: Array<{ id: string; name: string }> }>("/api/admin/finance/discrepancies");
  return (
    <div className="grid gap-5">
      <Panel title="Open a discrepancy">
        <StaffForm
          submitLabel="Open"
          className="sm:grid-cols-3 sm:items-end"
          onSubmit={async (form) => {
            const difference = Number(text(form, "difference"));
            if (!Number.isFinite(difference)) return "Enter the difference in rupees (negative if short).";
            const result = await act("/api/admin/finance/discrepancies", { subject: text(form, "subject"), differencePaise: Math.round(difference * 100), description: text(form, "description"), assignedTo: text(form, "assignee") || null });
            if (result.ok) list.reload();
            return result;
          }}
        >
          <Field label="About" hint="e.g. bank:UTR123 or an order number">
            <input className="field" name="subject" required />
          </Field>
          <Field label="Difference (₹)">
            <input className="field" name="difference" inputMode="decimal" required />
          </Field>
          <Field label="Assign to">
            <select className="field" name="assignee" defaultValue="">
              <option value="">Nobody yet</option>
              {list.data?.people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-3">
            <Field label="What looks wrong">
              <input className="field" name="description" required />
            </Field>
          </div>
        </StaffForm>
      </Panel>
      <Loading state={list} />
      {list.data?.discrepancies.map((item) => (
        <Panel key={item.id} title={`${item.subject} · ${rupees(item.differencePaise)}`} actions={<Pill tone={item.status === "open" ? "warn" : "good"}>{item.status}</Pill>}>
          <p className="text-sm">{item.description}</p>
          <p className="mt-1 text-xs text-ink-soft">
            Opened {when(item.createdAt)} by {item.createdByName ?? "—"} · assigned to {item.assignedName ?? "nobody"}
          </p>
          {item.status === "resolved" ? (
            <p className="mt-2 text-sm">
              Resolved by {item.resolvedByName}: {item.resolution}
            </p>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">Assign to</span>
                <select
                  className="field"
                  value={item.assignedTo ?? ""}
                  onChange={async (event) => {
                    await act(`/api/admin/finance/discrepancies/${item.id}`, { assignedTo: event.target.value || null });
                    list.reload();
                  }}
                >
                  <option value="">Nobody</option>
                  {list.data!.people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
              <StaffForm
                submitLabel="Mark resolved"
                onSubmit={async (form) => {
                  const result = await act(`/api/admin/finance/discrepancies/${item.id}`, { resolution: text(form, "resolution") });
                  if (result.ok) list.reload();
                  return result;
                }}
              >
                <Field label="How it was resolved">
                  <input className="field" name="resolution" required />
                </Field>
              </StaffForm>
            </div>
          )}
        </Panel>
      ))}
    </div>
  );
}

type Entry = { id: number; kind: string; reference: string; effectiveDate: string; amountPaise: number; payoutReference: string | null; memo: string | null; reversalOf: number | null; reason: string | null; order: string | null; by: string | null };
const REVERSIBLE = new Set(["collection", "payout", "bank_receipt", "expense", "marketing_spend"]);

function Ledger() {
  const ledger = useStaffData<{ entries: Entry[] }>("/api/admin/finance/ledger");
  const reversed = new Set((ledger.data?.entries ?? []).map((entry) => entry.reversalOf).filter((id) => id != null));
  return (
    <Panel title="Ledger (latest 200)">
      <p className="mb-3 text-sm text-ink-soft">Entries are never edited. A mistake in a manual entry is corrected with a reversal that points at it and records who, when and why.</p>
      <Loading state={ledger} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-line text-ink-soft">
            <tr>
              <th className="py-2 pr-3">Date</th>
              <th className="pr-3">Kind</th>
              <th className="pr-3">Reference</th>
              <th className="pr-3">Order</th>
              <th className="pr-3 text-right">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ledger.data?.entries.map((entry) => (
              <tr key={entry.id} className="border-b border-line/60 align-top">
                <td className="py-1.5 pr-3">{entry.effectiveDate}</td>
                <td className="pr-3">
                  {label(entry.kind)}
                  {entry.reversalOf ? <span className="block text-xs text-ink-soft">reversal: {entry.reason}</span> : null}
                </td>
                <td className="pr-3 font-mono text-xs">
                  {entry.reference}
                  {entry.by ? <span className="block font-sans text-ink-soft">{entry.by}</span> : null}
                </td>
                <td className="pr-3">
                  {entry.order ? (
                    <a href={`/staff/orders/${entry.order}`} className="font-mono">
                      {entry.order}
                    </a>
                  ) : null}
                </td>
                <td className="pr-3 text-right tabular-nums">{rupees(entry.amountPaise)}</td>
                <td className="py-1">
                  {REVERSIBLE.has(entry.kind) && entry.reversalOf == null && !reversed.has(entry.id) ? (
                    <ActionButton
                      label="Reverse"
                      run={async () => {
                        const reason = window.prompt(`Why reverse ${entry.reference}?`);
                        if (!reason) return { ok: false, status: 0, message: "Give a reason to reverse.", data: {} };
                        return act("/api/admin/finance/ledger", { reference: entry.reference, reason });
                      }}
                      done={ledger.reload}
                    />
                  ) : reversed.has(entry.id) ? (
                    <Pill tone="bad">reversed</Pill>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

type ExpenseList = {
  categories: Record<string, string>;
  totalPaise: number;
  byCategory: Record<string, number>;
  byStore: Record<string, number>;
  expenses: Array<{ reference: string; date: string; category: string; store: string | null; amountPaise: number; memo: string | null; reversal: boolean; reversed: boolean; by: string | null }>;
};

function Expenses() {
  const [filters, setFilters] = useState(() => ({ from: `${today().slice(0, 8)}01`, to: today(), category: "", location: "" }));
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const state = useStaffData<ExpenseList>(`/api/admin/finance/expenses?${query}`);
  const places = useStaffData<{ locations: Array<{ code: string; name: string; active: boolean }> }>("/api/admin/locations");
  const categories = state.data?.categories ?? {};
  const stores = (places.data?.locations ?? []).filter((row) => row.active);
  return (
    <>
      <Panel title="Record an expense">
        <StaffForm
          submitLabel="Record expense"
          onSubmit={async (form) => {
            const amount = toPaise(form.get("amount"));
            if (amount == null || Number.isNaN(amount)) return "Enter the amount in rupees, e.g. 1500.00.";
            const result = await act("/api/admin/finance/spend", { kind: "expense", category: text(form, "category"), locationCode: text(form, "location") || null, effectiveDate: text(form, "date"), amountPaise: amount, reference: text(form, "reference") || undefined, memo: text(form, "memo") || undefined });
            if (result.ok) state.reload();
            return result;
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Category">
              <select name="category" className="field" required>
                {Object.entries(categories).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Store" hint="Leave as company-wide unless it belongs to one store.">
              <select name="location" className="field" defaultValue="">
                <option value="">Company-wide</option>
                {stores.map((row) => (
                  <option key={row.code} value={row.code}>
                    {row.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Date">
              <input name="date" type="date" className="field" required defaultValue={today()} />
            </Field>
            <Field label="Amount (₹)">
              <input name="amount" className="field" inputMode="decimal" required />
            </Field>
            <Field label="Bill or voucher number (optional)" hint="Stops the same bill being entered twice.">
              <input name="reference" className="field" pattern="[A-Za-z0-9][A-Za-z0-9_.\/:\-]{2,79}" />
            </Field>
            <Field label="Note">
              <input name="memo" className="field" maxLength={300} placeholder="e.g. December shop rent" />
            </Field>
          </div>
        </StaffForm>
      </Panel>
      <Panel
        title={`Expenses: ${rupees(state.data?.totalPaise ?? 0)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <input type="date" className="field !py-1.5" aria-label="From" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} />
            <input type="date" className="field !py-1.5" aria-label="To" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} />
            <select className="field !py-1.5" aria-label="Category filter" value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })}>
              <option value="">All categories</option>
              {Object.entries(categories).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            <select className="field !py-1.5" aria-label="Store filter" value={filters.location} onChange={(event) => setFilters({ ...filters, location: event.target.value })}>
              <option value="">All stores</option>
              {stores.map((row) => (
                <option key={row.code} value={row.code}>
                  {row.name}
                </option>
              ))}
            </select>
          </div>
        }
      >
        <Loading state={state} />
        {state.data ? (
          <>
            <ul className="mb-3 flex flex-wrap gap-2 text-sm">
              {Object.entries(state.data.byCategory).map(([key, value]) => (
                <li key={key} className="rounded-full border border-line bg-white/60 px-3 py-1">
                  {categories[key] ?? label(key)}: {rupees(value)}
                </li>
              ))}
            </ul>
            {state.data.expenses.length === 0 ? <p className="text-sm text-ink-soft">No expenses in this period.</p> : null}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-line text-ink-soft">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="pr-3">Category</th>
                    <th className="pr-3">Store</th>
                    <th className="pr-3">Note</th>
                    <th className="text-right">Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {state.data.expenses.map((row) => (
                    <tr key={row.reference} className="border-b border-line/60">
                      <td className="py-1.5 pr-3">{row.date}</td>
                      <td className="pr-3">{categories[row.category] ?? label(row.category)}</td>
                      <td className="pr-3">{row.store ?? "Company"}</td>
                      <td className="pr-3">
                        {row.memo} {row.reversal ? <Pill tone="warn">reversal</Pill> : null} {row.reversed ? <Pill tone="bad">reversed</Pill> : null}
                      </td>
                      <td className="text-right tabular-nums">{rupees(row.amountPaise)}</td>
                      <td className="text-right">
                        {!row.reversal && !row.reversed ? (
                          <ActionButton
                            label="Reverse"
                            run={async () => {
                              const reason = window.prompt("Why reverse this expense?");
                              return reason ? act("/api/admin/finance/ledger", { reference: row.reference, reason }) : { ok: false, status: 0, message: "A reason is needed.", data: {} };
                            }}
                            done={state.reload}
                          />
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </Panel>
    </>
  );
}
