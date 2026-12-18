"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, StaffForm, statusTone, text, useStaffData, when } from "./kit";

type Lot = { lotCode: string; sku: string; state: string; holdReason: string | null; packedOn: string | null; bestBefore: string; onHand: number; reserved: number };
type CatalogueRow = { slug: string; name: string | null; packs: Array<{ sku: string }> };

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export function Inventory() {
  const lots = useStaffData<{ lots: Lot[] }>("/api/admin/lots");
  const catalogue = useStaffData<{ products: CatalogueRow[] }>("/api/admin/catalogue");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const rows = (lots.data?.lots ?? []).filter((lot) => !filter || lot.sku.includes(filter.toUpperCase()) || lot.lotCode.includes(filter.toUpperCase()));
  const skus = (catalogue.data?.products ?? []).flatMap((product) => product.packs.map((pack) => ({ sku: pack.sku, name: product.name ?? product.slug })));
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Inventory</h1>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Panel title="Receive a packed lot">
        <p className="mb-3 text-sm text-ink-soft">New lots start unreleased. Release them once labels and quality are checked.</p>
        <StaffForm
          submitLabel="Receive lot"
          className="sm:grid-cols-5 sm:items-end"
          onSubmit={async (form) => {
            const result = await act("/api/admin/lots", {
              sku: text(form, "sku"),
              lotCode: text(form, "lotCode"),
              packedOn: text(form, "packedOn") || null,
              bestBefore: text(form, "bestBefore"),
              quantity: Number(text(form, "quantity")),
            });
            if (result.ok) {
              setNotice(`Lot ${String(result.data.lotCode ?? "")} received. It is not on sale until released.`);
              lots.reload();
            }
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
          <Field label="Lot code">
            <input className="field uppercase" name="lotCode" required pattern="[A-Za-z0-9\-]+" />
          </Field>
          <Field label="Packed on">
            <input className="field" name="packedOn" type="date" max={today()} />
          </Field>
          <Field label="Best before">
            <input className="field" name="bestBefore" type="date" required />
          </Field>
          <Field label="Packs">
            <input className="field" name="quantity" type="number" min={1} required />
          </Field>
        </StaffForm>
      </Panel>
      <Panel title="Lots" actions={<input className="field !w-48 !py-1.5 text-sm" placeholder="Filter by SKU or lot" aria-label="Filter lots" value={filter} onChange={(event) => setFilter(event.target.value)} />}>
        <Loading state={lots} />
        {lots.data ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line text-ink-soft">
                <tr>
                  <th className="py-2 pr-3">Lot</th>
                  <th className="pr-3">SKU</th>
                  <th className="pr-3">State</th>
                  <th className="pr-3">Best before</th>
                  <th className="pr-3 text-right">On hand</th>
                  <th className="pr-3 text-right">Held for orders</th>
                  <th className="text-right">Free</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((lot) => {
                  const expired = lot.bestBefore < today();
                  return (
                    <tr key={lot.lotCode} className="border-b border-line/60">
                      <td className="py-2 pr-3">
                        <Link href={`/staff/inventory/${lot.lotCode}`} className="font-mono">
                          {lot.lotCode}
                        </Link>
                      </td>
                      <td className="pr-3 font-mono">{lot.sku}</td>
                      <td className="pr-3">
                        <Pill tone={statusTone(lot.state)}>{label(lot.state)}</Pill>
                      </td>
                      <td className="pr-3">
                        {lot.bestBefore} {expired ? <Pill tone="bad">expired</Pill> : null}
                      </td>
                      <td className="pr-3 text-right tabular-nums">{lot.onHand}</td>
                      <td className="pr-3 text-right tabular-nums">{lot.reserved}</td>
                      <td className="text-right tabular-nums">{lot.onHand - lot.reserved}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

type LotDetailData = {
  lot: Lot;
  movements: Array<{ id: number; kind: string; quantity: number; reason: string | null; at: string; orderReference: string | null; by: string | null }>;
  holds: Array<{ quantity: number; expiresAt: string | null; orderReference: string }>;
};

export function LotDetail() {
  const { code } = useParams<{ code: string }>();
  const detail = useStaffData<LotDetailData>(`/api/admin/lots/${encodeURIComponent(code)}`);
  const [notice, setNotice] = useState<string | null>(null);
  if (!detail.data) return <Loading state={detail} />;
  const { lot, movements, holds } = detail.data;
  const base = `/api/admin/lots/${lot.lotCode}`;
  const done = (message: string) => () => {
    setNotice(message);
    detail.reload();
  };
  return (
    <div className="grid gap-5">
      <p className="text-sm">
        <Link href="/staff/inventory">← Inventory</Link>
      </p>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-mono text-3xl">{lot.lotCode}</h1>
        <Pill tone={statusTone(lot.state)}>{label(lot.state)}</Pill>
      </div>
      <p className="text-sm">
        <span className="font-mono">{lot.sku}</span> · packed {lot.packedOn ?? "—"} · best before {lot.bestBefore} · {lot.onHand} on hand, {lot.reserved} held for orders
        {lot.holdReason ? ` · on hold: ${lot.holdReason}` : ""}
      </p>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <div className="grid gap-5 md:grid-cols-2">
        <Panel title="Release or hold">
          {lot.state === "released" ? (
            <StaffForm
              submitLabel="Put on hold"
              onSubmit={async (form) => {
                const result = await act(base, { state: "held", reason: text(form, "reason") });
                if (result.ok) done("Lot on hold. It will not be sold or packed.")();
                return result;
              }}
            >
              <Field label="Why">
                <input className="field" name="reason" required />
              </Field>
            </StaffForm>
          ) : lot.state === "written_off" ? (
            <p className="text-sm text-ink-soft">This lot has been written off.</p>
          ) : (
            <ActionButton label="Release for sale" variant="primary" run={() => act(base, { state: "released" })} done={done("Lot released for sale.")} />
          )}
          {lot.state === "held" ? <p className="mt-2 text-xs text-ink-soft">Orders already holding packs from this lot will be packed from another lot.</p> : null}
        </Panel>
        <Panel title="Write off or correct the count">
          <StaffForm
            submitLabel="Save change"
            onSubmit={async (form) => {
              const kind = text(form, "kind");
              const quantity = Number(text(form, "quantity"));
              const result = await act(`${base}/stock`, { kind, quantity, reason: text(form, "reason") });
              if (result.ok) done(kind === "write_off" ? "Written off." : "Count corrected.")();
              return result;
            }}
          >
            <Field label="Change">
              <select className="field" name="kind">
                <option value="write_off">Write off damaged or unsellable packs</option>
                <option value="adjust">Correct the count (use − for fewer)</option>
              </select>
            </Field>
            <Field label="Packs">
              <input className="field" name="quantity" type="number" required />
            </Field>
            <Field label="Reason">
              <input className="field" name="reason" required />
            </Field>
          </StaffForm>
        </Panel>
      </div>
      {holds.length ? (
        <Panel title="Held for orders">
          <ul className="text-sm">
            {holds.map((hold, index) => (
              <li key={index}>
                <Link href={`/staff/orders/${hold.orderReference}`} className="font-mono">
                  {hold.orderReference}
                </Link>{" "}
                ×{hold.quantity}
                {hold.expiresAt ? ` until ${when(hold.expiresAt)}` : ""}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <Panel title="Stock ledger">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-ink-soft">
            <tr>
              <th className="py-2 pr-3">When</th>
              <th className="pr-3">What</th>
              <th className="pr-3 text-right">Packs</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {movements.map((move) => (
              <tr key={move.id} className="border-b border-line/60 align-top">
                <td className="py-2 pr-3 text-xs">{when(move.at)}</td>
                <td className="pr-3">{label(move.kind)}</td>
                <td className="pr-3 text-right tabular-nums">{move.quantity > 0 ? `+${move.quantity}` : move.quantity}</td>
                <td className="text-xs">
                  {move.orderReference ? (
                    <Link href={`/staff/orders/${move.orderReference}`} className="font-mono">
                      {move.orderReference}
                    </Link>
                  ) : null}{" "}
                  {move.reason ?? ""} {move.by ? <span className="text-ink-soft">· {move.by}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
