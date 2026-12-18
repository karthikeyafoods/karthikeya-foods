"use client";
/**
 * Suppliers, purchase orders, goods receipts, supplier invoices, payments,
 * returns and statements.
 */
import { useState } from "react";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, statusTone, text, toPaise, useStaffData, when } from "./kit";

type Supplier = { code: string; name: string; gstin: string | null; phone: string | null; email: string | null; paymentTermsDays: number | null; active: boolean; owedPaise: number };
type Order = {
  number: string;
  status: string;
  supplier: string;
  supplierCode: string;
  expectedOn: string | null;
  createdAt: string;
  totalPaise: number;
  lines: Array<{ materialCode: string; material: string; unit: string; quantity: number; receivedQuantity: number; linePaise: number; gstBp: number | null }>;
};
type MaterialOption = { code: string; name: string; unit: string };
type Statement = { supplier: { name: string }; balancePaise: number; lines: Array<{ date: string; kind: string; reference: string; amountPaise: number; balancePaise: number; memo: string | null }>; overdue: Array<{ invoiceNumber: string; dueDate: string; totalPaise: number }> };

export function Purchasing() {
  const suppliers = useStaffData<{ suppliers: Supplier[] }>("/api/admin/suppliers");
  const orders = useStaffData<{ orders: Order[]; materials: MaterialOption[] }>("/api/admin/purchase-orders");
  const [statementFor, setStatementFor] = useState<string | null>(null);
  const reload = () => {
    suppliers.reload();
    orders.reload();
  };
  const supplierOptions = (suppliers.data?.suppliers ?? []).filter((row) => row.active);
  const materialOptions = orders.data?.materials ?? [];

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Purchases and suppliers</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">Order from suppliers, receive goods (each line becomes a material lot waiting for quality release), record their invoices and your payments. Payments appear in the money ledger.</p>
      </div>

      <Panel title="Suppliers">
        <Loading state={suppliers} />
        {suppliers.data?.suppliers.length === 0 ? <p className="text-sm text-ink-soft">No suppliers yet.</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="text-left text-ink-soft">
                <th className="py-1">Supplier</th>
                <th>Terms</th>
                <th className="text-right">Owed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {suppliers.data?.suppliers.map((row) => (
                <tr key={row.code} className="border-t border-line">
                  <td className="py-1.5">
                    <strong>{row.name}</strong> <span className="text-xs text-ink-soft">{row.code}</span> {row.active ? null : <Pill>inactive</Pill>}
                  </td>
                  <td>{row.paymentTermsDays == null ? "—" : `${row.paymentTermsDays} days`}</td>
                  <td className="text-right">{rupees(row.owedPaise)}</td>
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
        {statementFor ? <SupplierStatement code={statementFor} /> : null}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold">Add a supplier</summary>
          <StaffForm
            className="mt-3"
            submitLabel="Add supplier"
            onSubmit={async (form) => {
              const terms = text(form, "terms");
              const result = await act("/api/admin/suppliers", { code: text(form, "code"), name: text(form, "name"), gstin: text(form, "gstin") || null, phone: text(form, "phone") || null, email: text(form, "email") || null, address: text(form, "address") || null, paymentTermsDays: terms ? Number(terms) : null });
              if (result.ok) reload();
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
              <Field label="GSTIN (optional)">
                <input name="gstin" className="field" maxLength={15} />
              </Field>
              <Field label="Phone">
                <input name="phone" className="field" inputMode="tel" />
              </Field>
              <Field label="Email">
                <input name="email" className="field" type="email" />
              </Field>
              <Field label="Payment terms (days)">
                <input name="terms" className="field" type="number" min={0} max={365} />
              </Field>
            </div>
            <Field label="Address">
              <input name="address" className="field" />
            </Field>
          </StaffForm>
        </details>
      </Panel>

      <Panel title="Purchase orders">
        <Loading state={orders} />
        {orders.data?.orders.length === 0 ? <p className="text-sm text-ink-soft">No purchase orders yet.</p> : null}
        <ul className="grid gap-3">
          {orders.data?.orders.map((order) => (
            <li key={order.number} className="rounded-xl border border-line bg-white/60 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{order.number}</strong> · {order.supplier} · {rupees(order.totalPaise)} incl. GST
                </span>
                <Pill tone={statusTone(order.status === "partly_received" ? "pending" : order.status === "received" ? "delivered" : order.status)}>{label(order.status)}</Pill>
              </div>
              <p className="text-xs text-ink-soft">
                Raised {when(order.createdAt)}
                {order.expectedOn ? ` · expected ${order.expectedOn}` : ""}
              </p>
              <ul className="mt-1">
                {order.lines.map((line) => (
                  <li key={line.materialCode}>
                    {line.material}: {line.receivedQuantity.toLocaleString("en-IN")} of {line.quantity.toLocaleString("en-IN")} {line.unit} received · {rupees(line.linePaise)}
                    {line.gstBp != null ? ` + GST ${line.gstBp / 100}%` : ""}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-2">
                {order.status === "draft" ? <ActionButton label="Approve" variant="primary" run={() => act(`/api/admin/purchase-orders/${order.number}/decision`, { action: "approve" })} done={reload} /> : null}
                {order.status === "draft" || order.status === "approved" ? (
                  <ActionButton
                    label="Cancel"
                    run={async () => {
                      const reason = window.prompt("Why is the order cancelled?");
                      return reason ? act(`/api/admin/purchase-orders/${order.number}/decision`, { action: "cancel", reason }) : { ok: false, status: 0, message: "A reason is needed.", data: {} };
                    }}
                    done={reload}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold">Raise a purchase order</summary>
          <Lines
            submitLabel="Raise order"
            suppliers={supplierOptions}
            materials={materialOptions}
            withPrice
            onSubmit={async (common, lines) => {
              const result = await act("/api/admin/purchase-orders", { supplierCode: common.supplier, expectedOn: common.date || undefined, lines });
              if (result.ok) reload();
              return result;
            }}
          />
        </details>
      </Panel>

      <Panel title="Receive goods">
        <p className="mb-3 text-sm text-ink-soft">Record what arrived. Against an approved order the cost comes from the order; otherwise enter the cost of each lot if you know it.</p>
        <Lines
          submitLabel="Receive"
          suppliers={supplierOptions}
          materials={materialOptions}
          withLot
          withOrder={(orders.data?.orders ?? []).filter((order) => order.status === "approved" || order.status === "partly_received").map((order) => order.number)}
          onSubmit={async (common, lines) => {
            const result = await act("/api/admin/goods-receipts", { supplierCode: common.supplier, purchaseOrderNumber: common.order || undefined, receivedOn: common.date || undefined, supplierChallan: common.challan || undefined, lines });
            if (result.ok) reload();
            return result;
          }}
        />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Record a supplier invoice">
          <StaffForm
            submitLabel="Record invoice"
            onSubmit={async (form) => {
              const taxable = toPaise(form.get("taxable"));
              const tax = toPaise(form.get("tax")) ?? 0;
              if (taxable == null || Number.isNaN(taxable) || Number.isNaN(tax)) return "Amounts are rupees and paise.";
              const result = await act("/api/admin/supplier-invoices", { supplierCode: text(form, "supplier"), invoiceNumber: text(form, "number"), invoiceDate: text(form, "date"), dueDate: text(form, "due") || undefined, taxablePaise: taxable, taxPaise: tax, goodsReceiptNumber: text(form, "grn") || undefined });
              if (result.ok) reload();
              return result;
            }}
          >
            <SupplierSelect suppliers={supplierOptions} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Their invoice number">
                <input name="number" className="field" required />
              </Field>
              <Field label="Invoice date">
                <input name="date" className="field" type="date" required />
              </Field>
              <Field label="Taxable value (₹)">
                <input name="taxable" className="field" inputMode="decimal" required />
              </Field>
              <Field label="GST (₹)">
                <input name="tax" className="field" inputMode="decimal" />
              </Field>
              <Field label="Due date" hint="Defaults to the supplier's terms.">
                <input name="due" className="field" type="date" />
              </Field>
              <Field label="Goods receipt number (optional)">
                <input name="grn" className="field" />
              </Field>
            </div>
          </StaffForm>
        </Panel>
        <Panel title="Pay a supplier">
          <StaffForm
            submitLabel="Record payment"
            onSubmit={async (form) => {
              const amount = toPaise(form.get("amount"));
              if (amount == null || Number.isNaN(amount)) return "Enter the amount in rupees.";
              const result = await act("/api/admin/supplier-payments", { supplierCode: text(form, "supplier"), amountPaise: amount, paidOn: text(form, "date"), method: text(form, "method"), reference: text(form, "reference"), invoiceNumber: text(form, "invoice") || undefined });
              if (result.ok) reload();
              return result;
            }}
          >
            <SupplierSelect suppliers={supplierOptions} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount (₹)">
                <input name="amount" className="field" inputMode="decimal" required />
              </Field>
              <Field label="Paid on">
                <input name="date" className="field" type="date" required />
              </Field>
              <Field label="Method">
                <select name="method" className="field">
                  <option value="bank">Bank transfer</option>
                  <option value="upi">UPI</option>
                  <option value="cheque">Cheque</option>
                  <option value="cash">Cash</option>
                </select>
              </Field>
              <Field label="UTR / cheque / receipt number">
                <input name="reference" className="field" required />
              </Field>
              <Field label="Against invoice (optional)">
                <input name="invoice" className="field" />
              </Field>
            </div>
          </StaffForm>
        </Panel>
      </div>
      <Panel title="Return goods to a supplier">
        <StaffForm
          submitLabel="Record return"
          onSubmit={async (form) => {
            const amount = toPaise(form.get("amount"));
            if (amount == null || Number.isNaN(amount)) return "Enter the debit note value in rupees.";
            const result = await act("/api/admin/supplier-returns", { lotCode: text(form, "lot"), quantity: Number(text(form, "quantity")), amountPaise: amount, reason: text(form, "reason") });
            if (result.ok) reload();
            return result;
          }}
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Material lot code">
              <input name="lot" className="field" required />
            </Field>
            <Field label="Quantity going back">
              <input name="quantity" className="field" type="number" min={1} required />
            </Field>
            <Field label="Debit note value (₹)">
              <input name="amount" className="field" inputMode="decimal" required />
            </Field>
            <Field label="Reason">
              <input name="reason" className="field" required />
            </Field>
          </div>
        </StaffForm>
      </Panel>
    </div>
  );
}

function SupplierSelect({ suppliers }: { suppliers: Supplier[] }) {
  return (
    <Field label="Supplier">
      <select name="supplier" className="field" required>
        {suppliers.map((row) => (
          <option key={row.code} value={row.code}>
            {row.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A supplier + lines form used for purchase orders and goods receipts. */
function Lines({
  submitLabel,
  suppliers,
  materials,
  withPrice,
  withLot,
  withOrder,
  onSubmit,
}: {
  submitLabel: string;
  suppliers: Supplier[];
  materials: MaterialOption[];
  withPrice?: boolean;
  withLot?: boolean;
  withOrder?: string[];
  onSubmit: (common: Record<string, string>, lines: Array<Record<string, unknown>>) => Promise<Awaited<ReturnType<typeof act>>>;
}) {
  const [count, setCount] = useState(1);
  if (suppliers.length === 0) return <Notice>Add a supplier first.</Notice>;
  return (
    <StaffForm
      className="mt-3"
      submitLabel={submitLabel}
      onSubmit={async (form) => {
        const lines: Array<Record<string, unknown>> = [];
        for (let index = 0; index < count; index += 1) {
          const materialCode = text(form, `m${index}`);
          if (!materialCode) continue;
          const line: Record<string, unknown> = { materialCode, quantity: Number(text(form, `q${index}`)) };
          if (withPrice) {
            const price = toPaise(form.get(`p${index}`));
            if (price == null || Number.isNaN(price)) return `Line ${index + 1}: enter the price in rupees.`;
            line.linePaise = price;
            const gst = text(form, `g${index}`);
            if (gst) line.gstBp = Math.round(Number(gst) * 100);
          }
          if (withLot) {
            line.lotCode = text(form, `l${index}`);
            line.bestBefore = text(form, `b${index}`) || undefined;
            const cost = toPaise(form.get(`c${index}`));
            if (Number.isNaN(cost)) return `Line ${index + 1}: cost is rupees and paise.`;
            if (cost != null) line.costPaise = cost;
          }
          lines.push(line);
        }
        if (!lines.length) return "Add at least one line.";
        const result = await onSubmit({ supplier: text(form, "supplier"), order: text(form, "order"), date: text(form, "date"), challan: text(form, "challan") }, lines);
        if (result.ok) setCount(1);
        return result;
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <SupplierSelect suppliers={suppliers} />
        {withOrder ? (
          <Field label="Purchase order (optional)">
            <select name="order" className="field" defaultValue="">
              <option value="">No order</option>
              {withOrder.map((number) => (
                <option key={number} value={number}>
                  {number}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label={withLot ? "Received on" : "Expected on"}>
          <input name="date" className="field" type="date" />
        </Field>
        {withLot ? (
          <Field label="Supplier challan (optional)">
            <input name="challan" className="field" />
          </Field>
        ) : null}
      </div>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={`grid gap-2 ${withLot ? "sm:grid-cols-[2fr_1fr_1fr_1fr_1fr]" : "sm:grid-cols-[2fr_1fr_1fr_1fr]"}`}>
          <select name={`m${index}`} className="field" aria-label={`Material ${index + 1}`} defaultValue="">
            <option value="">Material</option>
            {materials.map((row) => (
              <option key={row.code} value={row.code}>
                {row.name} ({row.unit})
              </option>
            ))}
          </select>
          <input name={`q${index}`} className="field" type="number" min={1} placeholder="Quantity" aria-label={`Quantity ${index + 1}`} />
          {withPrice ? (
            <>
              <input name={`p${index}`} className="field" inputMode="decimal" placeholder="Line price ₹ (before GST)" aria-label={`Price ${index + 1}`} />
              <input name={`g${index}`} className="field" inputMode="decimal" placeholder="GST %" aria-label={`GST ${index + 1}`} />
            </>
          ) : null}
          {withLot ? (
            <>
              <input name={`l${index}`} className="field" placeholder="Lot code" aria-label={`Lot code ${index + 1}`} pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,39}" />
              <input name={`b${index}`} className="field" type="date" aria-label={`Best before ${index + 1}`} />
              <input name={`c${index}`} className="field" inputMode="decimal" placeholder="Cost ₹ (optional)" aria-label={`Cost ${index + 1}`} />
            </>
          ) : null}
        </div>
      ))}
      <button type="button" className="justify-self-start text-sm text-burgundy underline" onClick={() => setCount((n) => Math.min(n + 1, 100))}>
        Add a line
      </button>
    </StaffForm>
  );
}

function SupplierStatement({ code }: { code: string }) {
  const state = useStaffData<Statement>(`/api/admin/suppliers/${code}/statement`);
  return (
    <div className="mt-3 rounded-xl border border-line bg-ivory-deep p-3 text-sm">
      <Loading state={state} />
      {state.data ? (
        <>
          <p className="font-semibold">
            {state.data.supplier.name}: owed {rupees(state.data.balancePaise)}
          </p>
          {state.data.overdue.length ? <Notice tone="error">Overdue: {state.data.overdue.map((row) => `${row.invoiceNumber} (due ${row.dueDate}, ${rupees(row.totalPaise)})`).join(", ")}</Notice> : null}
          <table className="mt-2 w-full">
            <tbody>
              {state.data.lines.map((row, index) => (
                <tr key={index} className="border-t border-line">
                  <td className="py-1">{row.date}</td>
                  <td>{label(row.kind)}</td>
                  <td className="max-w-[16rem] truncate" title={row.memo ?? row.reference}>
                    {row.kind === "invoice" ? row.reference : (row.memo ?? "")}
                  </td>
                  <td className="text-right">{rupees(row.amountPaise)}</td>
                  <td className="text-right font-semibold">{rupees(row.balancePaise)}</td>
                  <td className="text-right">
                    {row.kind !== "invoice" && !row.reference.endsWith(":reversal") ? (
                      <ActionButton
                        label="Reverse"
                        run={async () => {
                          const reason = window.prompt("Why reverse this entry?");
                          return reason ? act("/api/admin/supplier-entries/reverse", { reference: row.reference, reason }) : { ok: false, status: 0, message: "A reason is needed.", data: {} };
                        }}
                        done={state.reload}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}
