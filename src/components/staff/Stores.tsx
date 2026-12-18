"use client";
/**
 * Stock by location and stock transfers. Main stock is what the website
 * sells; each store sells only from its own shelf, filled by transfers.
 */
import { useState } from "react";
import { act, ActionButton, Field, Loading, Notice, Panel, Pill, StaffForm, statusTone, text, useCan, useStaffData, when } from "./kit";

type Overview = {
  places: Array<{ id: string | null; code: string; name: string; kind: string }>;
  packs: Array<{ sku: string; name: string | null; minStockAlert: number | null; totalOnHand: number; cells: Array<{ place: string; onHand: number; sellable: number; low: boolean }> }>;
};
type Transfer = {
  number: string;
  status: string;
  from: { code: string; name: string };
  to: { code: string; name: string };
  note: string | null;
  closeReason: string | null;
  requestedAt: string;
  dispatchedAt: string | null;
  receivedAt: string | null;
  lines: Array<{ sku: string; quantity: number; received: number | null; damaged: number | null; short: number | null }>;
  canDecide: boolean;
  canDispatch: boolean;
  canReceive: boolean;
};

const STATUS_LABEL: Record<string, string> = { requested: "Requested", approved: "Approved", in_transit: "In transit", received: "Received", rejected: "Rejected", cancelled: "Cancelled" };

export function StockAndTransfers() {
  const can = useCan();
  const stock = useStaffData<Overview>("/api/admin/stock");
  const transfers = useStaffData<{ transfers: Transfer[] }>(can("stock.transfer") ? "/api/admin/transfers" : null);
  const [filter, setFilter] = useState("");
  const reload = () => {
    stock.reload();
    transfers.reload();
  };
  const packs = (stock.data?.packs ?? []).filter((pack) => !filter || `${pack.sku} ${pack.name ?? ""}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-3xl">Stock by location and transfers</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">
          Main stock is what the website sells. Each store sells only from its own shelf. Stock reaches a store by transfer: requested, approved by the sending side, dispatched (earliest expiry first) and received with any damage or shortage recorded.
        </p>
      </div>

      <Panel title="Stock by place" actions={<input className="field w-56 !py-1.5" placeholder="Filter by SKU or name" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter packs" />}>
        <Loading state={stock} />
        {stock.data ? (
          stock.data.places.length === 0 ? (
            <p className="text-sm text-ink-soft">You are not assigned to any location.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="text-left text-ink-soft">
                    <th className="py-1 pr-3">Pack</th>
                    {stock.data.places.map((place) => (
                      <th key={place.code} className="py-1 pr-3 text-right" title={place.name}>
                        {place.code === "MAIN" ? "Main (website)" : place.code}
                      </th>
                    ))}
                    <th className="py-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {packs.map((pack) => (
                    <tr key={pack.sku} className="border-t border-line">
                      <td className="py-1.5 pr-3">
                        <span className="font-semibold">{pack.name ?? "Unnamed"}</span> <span className="text-xs text-ink-soft">{pack.sku}</span>
                      </td>
                      {pack.cells.map((cell) => (
                        <td key={cell.place} className="py-1.5 pr-3 text-right">
                          {cell.onHand === 0 ? <span className="text-ink-soft">0</span> : cell.sellable === cell.onHand ? cell.onHand : `${cell.sellable} / ${cell.onHand}`}{" "}
                          {cell.low ? <Pill tone="warn">low</Pill> : null}
                        </td>
                      ))}
                      <td className="py-1.5 text-right font-semibold">{pack.totalOnHand}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-ink-soft">“8 / 10” means 8 sellable of 10 on hand (the rest are on hold, expired or held for online orders). “low” is at or below the pack&apos;s minimum stock alert.</p>
            </div>
          )
        ) : null}
      </Panel>

      {can("stock.transfer") ? (
        <>
          <Panel title="Request a transfer">
            {stock.data ? <RequestTransfer key={stock.data.places.map((place) => place.code).join()} places={stock.data.places} done={reload} /> : null}
          </Panel>
          <Panel title="Transfers">
            <Loading state={transfers} />
            {transfers.data?.transfers.length === 0 ? <p className="text-sm text-ink-soft">No transfers yet.</p> : null}
            <ul className="grid gap-3">
              {transfers.data?.transfers.map((transfer) => (
                <TransferCard key={transfer.number} transfer={transfer} done={reload} />
              ))}
            </ul>
          </Panel>
        </>
      ) : null}
    </div>
  );
}

function RequestTransfer({ places: visible, done }: { places: Overview["places"]; done: () => void }) {
  const [rows, setRows] = useState(1);
  // Store staff do not see main stock, but they request from it.
  const places = visible.some((place) => place.code === "MAIN") ? visible : [{ id: null, code: "MAIN", name: "Main stock (website)", kind: "main" }, ...visible];
  const [message, setMessage] = useState<string | null>(null);
  return (
    <StaffForm
      submitLabel="Request transfer"
      onSubmit={async (form) => {
        setMessage(null);
        const lines = Array.from({ length: rows }, (_, index) => ({ sku: text(form, `sku${index}`).toUpperCase(), quantity: Number(text(form, `qty${index}`)) })).filter((line) => line.sku);
        const result = await act("/api/admin/transfers", { from: text(form, "from"), to: text(form, "to"), lines, note: text(form, "note") || undefined });
        if (result.ok) {
          setMessage(`Requested ${String(result.data.number)}.`);
          setRows(1);
          done();
        }
        return result;
      }}
    >
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field label="From">
          <select name="from" className="field" required>
            {places.map((place) => (
              <option key={place.code} value={place.code}>
                {place.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="To" hint="You must be assigned to one end. The sending side approves.">
          <select name="to" className="field" required defaultValue={places[1]?.code}>
            {places.map((place) => (
              <option key={place.code} value={place.code}>
                {place.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="grid grid-cols-[1fr_7rem] gap-2">
          <input name={`sku${index}`} className="field" placeholder="SKU, e.g. KF-PALLI-100" required={index === 0} pattern="[A-Za-z0-9\-]+" />
          <input name={`qty${index}`} className="field" type="number" min={1} max={100000} placeholder="Packs" required={index === 0} />
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" className="text-sm text-burgundy underline" onClick={() => setRows((n) => Math.min(n + 1, 50))}>
          Add a line
        </button>
      </div>
      <Field label="Note (optional)">
        <input name="note" className="field" maxLength={500} />
      </Field>
      {message ? <Notice tone="ok">{message}</Notice> : null}
    </StaffForm>
  );
}

function TransferCard({ transfer, done }: { transfer: Transfer; done: () => void }) {
  const [receiving, setReceiving] = useState(false);
  return (
    <li className="rounded-xl border border-line bg-white/60 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>{transfer.number}</strong> · {transfer.from.name} → {transfer.to.name}
        </span>
        <Pill tone={statusTone(transfer.status === "in_transit" ? "pending" : transfer.status === "received" ? "delivered" : transfer.status)}>{STATUS_LABEL[transfer.status] ?? transfer.status}</Pill>
      </div>
      <p className="text-xs text-ink-soft">
        Requested {when(transfer.requestedAt)}
        {transfer.dispatchedAt ? ` · sent ${when(transfer.dispatchedAt)}` : ""}
        {transfer.receivedAt ? ` · received ${when(transfer.receivedAt)}` : ""}
        {transfer.note ? ` · ${transfer.note}` : ""}
        {transfer.closeReason ? ` · ${transfer.closeReason}` : ""}
      </p>
      <ul className="mt-2 grid gap-0.5">
        {transfer.lines.map((line) => (
          <li key={line.sku}>
            {line.sku} × {line.quantity}
            {line.received !== null ? ` — received ${line.received}${line.damaged ? `, damaged ${line.damaged}` : ""}${line.short ? `, short ${line.short}` : ""}` : ""}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        {transfer.canDecide ? (
          <>
            <ActionButton label="Approve" variant="primary" run={() => act(`/api/admin/transfers/${transfer.number}/decision`, { approve: true })} done={done} />
            <ActionButton
              label="Reject"
              run={async () => {
                const reason = window.prompt("Why is it rejected?");
                if (!reason) return { ok: false, status: 0, message: "A reason is needed to reject.", data: {} };
                return act(`/api/admin/transfers/${transfer.number}/decision`, { approve: false, reason });
              }}
              done={done}
            />
          </>
        ) : null}
        {transfer.canDispatch ? <ActionButton label="Dispatch" variant="primary" confirm="Take this stock off the sending shelf now?" run={() => act(`/api/admin/transfers/${transfer.number}/dispatch`)} done={done} /> : null}
        {transfer.status === "requested" || transfer.status === "approved" ? (
          <ActionButton
            label="Cancel"
            run={async () => {
              const reason = window.prompt("Why is it cancelled?");
              if (!reason) return { ok: false, status: 0, message: "A reason is needed to cancel.", data: {} };
              return act(`/api/admin/transfers/${transfer.number}/cancel`, { reason });
            }}
            done={done}
          />
        ) : null}
        {transfer.canReceive && !receiving ? (
          <button type="button" className="btn btn-primary !px-4 !py-2 text-sm" onClick={() => setReceiving(true)}>
            Receive
          </button>
        ) : null}
      </div>
      {receiving ? (
        <StaffForm
          className="mt-3"
          submitLabel="Record receipt"
          onSubmit={async (form) => {
            const lines = transfer.lines.map((line) => ({ sku: line.sku, received: Number(text(form, `r-${line.sku}`)), damaged: Number(text(form, `d-${line.sku}`) || 0) }));
            const result = await act(`/api/admin/transfers/${transfer.number}/receive`, { lines, note: text(form, "note") || undefined });
            if (result.ok) {
              setReceiving(false);
              done();
            }
            return result;
          }}
        >
          {transfer.lines.map((line) => (
            <div key={line.sku} className="grid grid-cols-[1fr_6rem_6rem] items-end gap-2">
              <span>
                {line.sku} (sent {line.quantity})
              </span>
              <Field label="Good">
                <input name={`r-${line.sku}`} className="field !py-1" type="number" min={0} max={line.quantity} defaultValue={line.quantity} required />
              </Field>
              <Field label="Damaged">
                <input name={`d-${line.sku}`} className="field !py-1" type="number" min={0} max={line.quantity} defaultValue={0} />
              </Field>
            </div>
          ))}
          <p className="text-xs text-ink-soft">Anything not counted as good or damaged is recorded as short.</p>
          <Field label="Note (optional)">
            <input name="note" className="field" maxLength={500} />
          </Field>
        </StaffForm>
      ) : null}
    </li>
  );
}
