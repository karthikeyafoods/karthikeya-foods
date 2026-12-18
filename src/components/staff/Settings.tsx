"use client";
import { useState } from "react";
import { act, ActionButton, Field, Loading, Notice, Panel, Pill, rupees, StaffForm, text, toPaise, useCan, useStaffData, when } from "./kit";

type Coupon = {
  code: string;
  kind: "percent" | "flat";
  value: number;
  skus: string[];
  minSubtotalPaise: number;
  startsAt: string;
  endsAt: string;
  maxUses: number | null;
  usedCount: number;
  active: boolean;
  approvedAt: string | null;
  budgetPaise: number | null;
  campaignId: string | null;
};

/** Local date-time input value → ISO in India time. */
const istIso = (value: string) => (value ? new Date(`${value}:00+05:30`).toISOString() : "");

export function Offers() {
  const can = useCan();
  const list = useStaffData<{ coupons: Coupon[] }>("/api/admin/coupons");
  const [notice, setNotice] = useState<string | null>(null);
  const done = (message: string) => () => {
    setNotice(message);
    list.reload();
  };
  const now = new Date().toISOString();
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Offers</h1>
      <p className="max-w-3xl text-sm text-ink-soft">
        Website discount codes with dates, eligible packs, limits and an optional budget. Marketing drafts an offer; it does nothing at checkout until the owner approves it. Once the budget is used, the code
        stops.
      </p>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Panel title="New offer">
        <StaffForm
          submitLabel={can("offers.approve") ? "Create and approve" : "Save for owner approval"}
          className="sm:grid-cols-3"
          onSubmit={async (form) => {
            const kind = text(form, "kind");
            const amount = text(form, "value");
            const value = kind === "percent" ? Math.round(Number(amount) * 100) : toPaise(amount);
            const min = toPaise(form.get("min"));
            const budget = toPaise(form.get("budget"));
            if (!value || Number.isNaN(value) || Number.isNaN(min) || Number.isNaN(budget)) return "Check the amounts: percent like 10, rupees like 50 or 49.50.";
            const result = await act("/api/admin/coupons", {
              code: text(form, "code"),
              kind,
              value,
              skus: text(form, "skus")
                .split(",")
                .map((sku) => sku.trim().toUpperCase())
                .filter(Boolean),
              minSubtotalPaise: min ?? 0,
              startsAt: istIso(text(form, "startsAt")),
              endsAt: istIso(text(form, "endsAt")),
              maxUses: text(form, "maxUses") ? Number(text(form, "maxUses")) : null,
              budgetPaise: budget,
              campaignId: text(form, "campaign") || null,
            });
            if (result.ok) done(can("offers.approve") ? "Offer created and approved." : "Offer saved. The owner needs to approve it.")();
            return result;
          }}
        >
          <Field label="Code">
            <input className="field uppercase" name="code" required pattern="[A-Za-z0-9_\-]{3,30}" />
          </Field>
          <Field label="Type">
            <select className="field" name="kind">
              <option value="percent">Percent off</option>
              <option value="flat">Rupees off</option>
            </select>
          </Field>
          <Field label="Amount" hint="Percent (10) or rupees (50)">
            <input className="field" name="value" inputMode="decimal" required />
          </Field>
          <Field label="Starts (India time)">
            <input className="field" name="startsAt" type="datetime-local" required />
          </Field>
          <Field label="Ends (India time)">
            <input className="field" name="endsAt" type="datetime-local" required />
          </Field>
          <Field label="Packs (SKUs)" hint="Comma-separated; blank means every pack">
            <input className="field uppercase" name="skus" />
          </Field>
          <Field label="Minimum basket (₹)">
            <input className="field" name="min" inputMode="decimal" />
          </Field>
          <Field label="Most uses">
            <input className="field" name="maxUses" type="number" min={1} />
          </Field>
          <Field label="Discount budget (₹)" hint="Stops the code when reached">
            <input className="field" name="budget" inputMode="decimal" />
          </Field>
          <Field label="Campaign tag">
            <input className="field" name="campaign" />
          </Field>
        </StaffForm>
      </Panel>
      <Panel title="Offers">
        <Loading state={list} />
        {list.data ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line text-ink-soft">
                <tr>
                  <th className="py-2 pr-3">Code</th>
                  <th className="pr-3">Discount</th>
                  <th className="pr-3">When</th>
                  <th className="pr-3">Limits</th>
                  <th className="pr-3">Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.coupons.map((coupon) => {
                  const live = coupon.active && coupon.approvedAt && coupon.startsAt <= now && coupon.endsAt > now;
                  return (
                    <tr key={coupon.code} className="border-b border-line/60 align-top">
                      <td className="py-2 pr-3 font-mono">
                        {coupon.code}
                        {coupon.campaignId ? <span className="block text-xs text-ink-soft">{coupon.campaignId}</span> : null}
                      </td>
                      <td className="pr-3">
                        {coupon.kind === "percent" ? `${coupon.value / 100}%` : rupees(coupon.value)}
                        <span className="block text-xs text-ink-soft">{coupon.skus.length ? coupon.skus.join(", ") : "all packs"}</span>
                      </td>
                      <td className="pr-3 text-xs">
                        {when(coupon.startsAt)} → {when(coupon.endsAt)}
                      </td>
                      <td className="pr-3 text-xs">
                        used {coupon.usedCount}
                        {coupon.maxUses ? ` of ${coupon.maxUses}` : ""}
                        {coupon.budgetPaise != null ? ` · budget ${rupees(coupon.budgetPaise)}` : ""}
                        {coupon.minSubtotalPaise ? ` · min ${rupees(coupon.minSubtotalPaise)}` : ""}
                      </td>
                      <td className="pr-3">
                        {!coupon.approvedAt ? <Pill tone="warn">needs approval</Pill> : !coupon.active ? <Pill tone="bad">paused</Pill> : live ? <Pill tone="good">live</Pill> : <Pill>scheduled or ended</Pill>}
                      </td>
                      <td className="flex flex-wrap gap-1 py-2">
                        {!coupon.approvedAt && can("offers.approve") ? (
                          <ActionButton label="Approve" variant="primary" confirm={`Approve ${coupon.code}?`} run={() => act(`/api/admin/coupons/${coupon.code}`, { approve: true })} done={done(`${coupon.code} approved.`)} />
                        ) : null}
                        <ActionButton
                          label={coupon.active ? "Pause" : "Resume"}
                          run={() => act(`/api/admin/coupons/${coupon.code}`, { active: !coupon.active })}
                          done={done(`${coupon.code} ${coupon.active ? "paused" : "resumed"}.`)}
                        />
                      </td>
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

type Pin = { pin: string; feePaise: number; etaDays: number | null; active: boolean };

export function DeliveryPins() {
  const can = useCan();
  const list = useStaffData<{ pins: Pin[] }>("/api/admin/delivery/pins");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const save = async (rows: unknown[], message: string) => {
    const result = await act("/api/admin/delivery/pins", { rows });
    if (result.ok) {
      setNotice(message);
      list.reload();
    }
    return result;
  };
  const pins = (list.data?.pins ?? []).filter((pin) => pin.pin.startsWith(filter));
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Delivery PINs</h1>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {can("delivery.manage") ? (
        <Panel title="Add or change PINs">
          <StaffForm
            submitLabel="Save PINs"
            onSubmit={async (form) => {
              const rows = text(form, "rows")
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => {
                  const [pin, fee, days, active] = line.split(",").map((cell) => cell.trim());
                  const feePaise = toPaise(fee ?? "");
                  return { pin, feePaise, etaDays: days ? Number(days) : null, active: active ? active.toLowerCase() !== "no" : true };
                });
              if (!rows.length) return "Add at least one line.";
              if (rows.some(row => !Number.isSafeInteger(row.feePaise))) return "Enter a confirmed fee for every PIN. Enter 0 only for free delivery.";
              return save(rows, `${rows.length} PINs saved.`);
            }}
          >
            <Field label="One per line: PIN, fee in rupees, delivery days, active (yes/no)" hint="Use confirmed courier rates. Enter 0 only for free delivery. Leave unknown days blank.">
              <textarea className="field min-h-28 font-mono text-sm" name="rows" required />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}
      <Panel title="Serviceable PINs" actions={<input className="field !w-40 !py-1.5 text-sm" placeholder="Filter by PIN" aria-label="Filter PINs" value={filter} onChange={(event) => setFilter(event.target.value.replace(/\D/g, ""))} />}>
        <Loading state={list} />
        {list.data ? (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-ink-soft">
              <tr>
                <th className="py-2 pr-3">PIN</th>
                <th className="pr-3">Fee</th>
                <th className="pr-3">Days</th>
                <th className="pr-3">Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pins.slice(0, 300).map((pin) => (
                <tr key={pin.pin} className="border-b border-line/60">
                  <td className="py-2 pr-3 font-mono">{pin.pin}</td>
                  <td className="pr-3">{rupees(pin.feePaise)}</td>
                  <td className="pr-3">{pin.etaDays ?? "—"}</td>
                  <td className="pr-3">{pin.active ? <Pill tone="good">delivering</Pill> : <Pill tone="bad">paused</Pill>}</td>
                  <td className="py-1">
                    {can("delivery.manage") ? (
                      <ActionButton label={pin.active ? "Pause" : "Resume"} run={() => save([{ ...pin, active: !pin.active }], `${pin.pin} ${pin.active ? "paused" : "resumed"}.`)} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {pins.length > 300 ? <p className="mt-2 text-xs text-ink-soft">Showing the first 300. Filter to find others.</p> : null}
      </Panel>
    </div>
  );
}
