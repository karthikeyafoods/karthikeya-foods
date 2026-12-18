"use client";
/**
 * Materials, quality release, confidential recipes and production batches.
 * Recipe quantities are shown only to people with production.recipes;
 * costs only to people with costs.view. Nothing is approved automatically.
 */
import { useState } from "react";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, statusTone, text, toPaise, useCan, useStaffData, when } from "./kit";

type Material = {
  code: string;
  name: string;
  kind: "raw" | "packaging";
  unit: string;
  minStock: number | null;
  active: boolean;
  usable: number;
  pendingQc: number;
  low: boolean;
  lots: Array<{ lotCode: string; state: string; bestBefore: string | null; receivedOn: string; onHand: number; supplier: string | null; expired: boolean; costPaise?: number | null }>;
};
type Recipe = { slug: string; name: string | null; version: number; status: string; yieldGrams: number; approvedAt: string | null; method?: string | null; lines?: Array<{ materialCode: string; material: string; unit: string; quantity: number }> };
type Batch = {
  number: string;
  sku: string;
  recipeVersion: number;
  status: string;
  plannedPacks: number;
  packsMade: number | null;
  lossGrams: number | null;
  lotCode: string | null;
  createdAt: string;
  qcNote: string | null;
  canRelease: boolean;
  materialCostPaise?: number | null;
  labourPaise?: number | null;
  overheadPaise?: number | null;
  costComplete?: boolean | null;
  unitCostPaise?: number | null;
  materials?: Array<{ lotCode: string; material: string; unit: string; quantity: number }>;
};

const TABS = [
  ["batches", "Batches"],
  ["materials", "Materials"],
  ["recipes", "Recipes"],
] as const;

export function Production() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("batches");
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Production</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">Materials are usable only after quality release. Batches follow the approved recipe; finished packs reach stock only when someone other than the person who made them releases the batch.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map(([key, name]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => setTab(key)} className={`rounded-full px-4 py-1.5 text-sm ${tab === key ? "bg-burgundy text-ivory" : "border border-line bg-white"}`}>
            {name}
          </button>
        ))}
      </div>
      {tab === "batches" ? <Batches /> : tab === "materials" ? <Materials /> : <Recipes />}
    </div>
  );
}

function Materials() {
  const can = useCan();
  const state = useStaffData<{ materials: Material[] }>("/api/admin/materials");
  const [filter, setFilter] = useState("");
  const rows = (state.data?.materials ?? []).filter((row) => !filter || `${row.code} ${row.name}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="grid gap-5">
      <Panel title="Materials" actions={<input className="field w-56 !py-1.5" placeholder="Filter" aria-label="Filter materials" value={filter} onChange={(event) => setFilter(event.target.value)} />}>
        <Loading state={state} />
        {rows.length === 0 && state.data ? <p className="text-sm text-ink-soft">No materials yet. Add the raw materials and packaging you buy.</p> : null}
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.code} className="rounded-xl border border-line bg-white/60 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{row.name}</strong> <span className="text-ink-soft">{row.code} · {row.kind}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span>
                    Usable {row.usable.toLocaleString("en-IN")} {row.unit}
                    {row.pendingQc ? ` · awaiting QC ${row.pendingQc.toLocaleString("en-IN")} ${row.unit}` : ""}
                  </span>
                  {row.low ? <Pill tone="warn">low</Pill> : null}
                </span>
              </div>
              {row.lots.length ? (
                <ul className="mt-2 grid gap-1">
                  {row.lots.map((lot) => (
                    <li key={lot.lotCode} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-1">
                      <span>
                        {lot.lotCode} · {lot.onHand.toLocaleString("en-IN")} {row.unit}
                        {lot.bestBefore ? ` · best before ${lot.bestBefore}` : ""}
                        {lot.supplier ? ` · ${lot.supplier}` : ""}
                        {lot.costPaise !== undefined ? ` · cost ${lot.costPaise == null ? "not recorded" : rupees(lot.costPaise)}` : ""}{" "}
                        <Pill tone={lot.expired ? "bad" : lot.state === "released" ? "good" : lot.state === "rejected" ? "bad" : "warn"}>{lot.expired ? "expired" : label(lot.state)}</Pill>
                      </span>
                      {lot.state === "pending_qc" && can("production.approve") ? (
                        <span className="flex gap-2">
                          <ActionButton label="Release" variant="primary" run={() => act(`/api/admin/material-lots/${lot.lotCode}/decision`, { release: true })} done={state.reload} />
                          <ActionButton
                            label="Reject"
                            run={async () => {
                              const note = window.prompt("Why is this lot rejected?");
                              return note ? act(`/api/admin/material-lots/${lot.lotCode}/decision`, { release: false, note }) : { ok: false, status: 0, message: "A reason is needed.", data: {} };
                            }}
                            done={state.reload}
                          />
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Add a material">
          <StaffForm
            submitLabel="Add material"
            onSubmit={async (form) => {
              const minStock = text(form, "minStock");
              const result = await act("/api/admin/materials", { code: text(form, "code"), name: text(form, "name"), kind: text(form, "kind"), unit: text(form, "unit"), minStock: minStock ? Number(minStock) : null });
              if (result.ok) state.reload();
              return result;
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Code">
                <input name="code" className="field" required pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,29}" placeholder="e.g. GROUNDNUT" />
              </Field>
              <Field label="Name">
                <input name="name" className="field" required maxLength={120} />
              </Field>
              <Field label="Type">
                <select name="kind" className="field">
                  <option value="raw">Raw material</option>
                  <option value="packaging">Packaging</option>
                </select>
              </Field>
              <Field label="Unit">
                <select name="unit" className="field">
                  <option value="g">grams</option>
                  <option value="ml">millilitres</option>
                  <option value="pcs">pieces</option>
                </select>
              </Field>
              <Field label="Low-stock alert at" hint="Optional, in the unit above.">
                <input name="minStock" className="field" type="number" min={0} />
              </Field>
            </div>
          </StaffForm>
        </Panel>
        <Panel title="Record stock without a purchase">
          <p className="mb-3 text-sm text-ink-soft">For an opening count or a sample. Purchases are received under Purchases. The lot waits for quality release.</p>
          <StaffForm
            submitLabel="Record lot"
            onSubmit={async (form) => {
              const cost = toPaise(form.get("cost"));
              if (Number.isNaN(cost)) return "Cost is rupees and paise, e.g. 600.00.";
              const result = await act("/api/admin/material-lots", { materialCode: text(form, "material"), lotCode: text(form, "lotCode"), quantity: Number(text(form, "quantity")), costPaise: cost, bestBefore: text(form, "bestBefore") || null, reason: text(form, "reason") });
              if (result.ok) state.reload();
              return result;
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Material">
                <select name="material" className="field" required>
                  {(state.data?.materials ?? []).filter((row) => row.active).map((row) => (
                    <option key={row.code} value={row.code}>
                      {row.name} ({row.unit})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Lot code">
                <input name="lotCode" className="field" required pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,39}" />
              </Field>
              <Field label="Quantity">
                <input name="quantity" className="field" type="number" min={1} required />
              </Field>
              <Field label="Cost of the lot (₹)" hint="Leave empty if not known; batch costs will then be flagged incomplete.">
                <input name="cost" className="field" inputMode="decimal" />
              </Field>
              <Field label="Best before">
                <input name="bestBefore" className="field" type="date" />
              </Field>
              <Field label="Where it came from">
                <input name="reason" className="field" required placeholder="Opening count" />
              </Field>
            </div>
          </StaffForm>
        </Panel>
      </div>
    </div>
  );
}

function Recipes() {
  const can = useCan();
  const state = useStaffData<{ recipes: Recipe[] }>("/api/admin/recipes");
  const materialsState = useStaffData<{ materials: Material[] }>(can("production.recipes") ? "/api/admin/materials" : null);
  const [lines, setLines] = useState(3);
  return (
    <div className="grid gap-5">
      <Panel title="Recipes">
        <Loading state={state} />
        {state.data?.recipes.length === 0 ? <p className="text-sm text-ink-soft">No recipes yet. Production cannot start until a recipe is entered and approved by a second person.</p> : null}
        {!can("production.recipes") ? <Notice>Recipe quantities are confidential. Your role sees which recipe versions exist, not their contents.</Notice> : null}
        <ul className="mt-3 grid gap-3">
          {state.data?.recipes.map((recipe) => (
            <li key={`${recipe.slug}@${recipe.version}`} className="rounded-xl border border-line bg-white/60 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{recipe.name ?? recipe.slug}</strong> · version {recipe.version} · yield {recipe.yieldGrams.toLocaleString("en-IN")} g
                </span>
                <span className="flex items-center gap-2">
                  <Pill tone={recipe.status === "approved" ? "good" : recipe.status === "draft" ? "warn" : "plain"}>{recipe.status}</Pill>
                  {recipe.status === "draft" && can("production.approve") ? <ActionButton label="Approve" variant="primary" confirm="Approve this recipe version for production?" run={() => act(`/api/admin/recipes/${recipe.slug}/approve`, { version: recipe.version })} done={state.reload} /> : null}
                </span>
              </div>
              {recipe.lines ? (
                <ul className="mt-2 grid gap-0.5">
                  {recipe.lines.map((line) => (
                    <li key={line.materialCode}>
                      {line.material}: {line.quantity.toLocaleString("en-IN")} {line.unit}
                    </li>
                  ))}
                </ul>
              ) : null}
              {recipe.method ? <p className="mt-2 whitespace-pre-line text-ink-soft">{recipe.method}</p> : null}
            </li>
          ))}
        </ul>
      </Panel>
      {can("production.recipes") ? (
        <Panel title="Enter a recipe version">
          <p className="mb-3 text-sm text-ink-soft">Enter the quantities from your own recipe for one batch and the finished powder it gives. Saving creates a draft; someone else approves it before use.</p>
          <StaffForm
            submitLabel="Save draft"
            onSubmit={async (form) => {
              const rows = Array.from({ length: lines }, (_, index) => ({ materialCode: text(form, `m${index}`), quantity: Number(text(form, `q${index}`)) })).filter((row) => row.materialCode && row.quantity);
              const result = await act(`/api/admin/recipes/${text(form, "slug")}`, { yieldGrams: Number(text(form, "yield")), lines: rows, method: text(form, "method") || undefined });
              if (result.ok) state.reload();
              return result;
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Product address" hint="As in the shop link, e.g. palli-karam-podi.">
                <input name="slug" className="field" required pattern="[a-z0-9\-]+" />
              </Field>
              <Field label="Finished powder from one batch (g)">
                <input name="yield" className="field" type="number" min={1} required />
              </Field>
            </div>
            {Array.from({ length: lines }, (_, index) => (
              <div key={index} className="grid grid-cols-[1fr_8rem] gap-2">
                <select name={`m${index}`} className="field" aria-label={`Material ${index + 1}`} defaultValue="">
                  <option value="">Choose a material</option>
                  {(materialsState.data?.materials ?? []).map((row) => (
                    <option key={row.code} value={row.code}>
                      {row.name} ({row.unit})
                    </option>
                  ))}
                </select>
                <input name={`q${index}`} className="field" type="number" min={1} placeholder="Quantity" aria-label={`Quantity ${index + 1}`} />
              </div>
            ))}
            <button type="button" className="justify-self-start text-sm text-burgundy underline" onClick={() => setLines((n) => Math.min(n + 1, 60))}>
              Add a line
            </button>
            <Field label="Method (optional, confidential)">
              <textarea name="method" className="field" rows={3} maxLength={4000} />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}
    </div>
  );
}

function Batches() {
  const can = useCan();
  const state = useStaffData<{ batches: Batch[] }>("/api/admin/batches");
  const [completing, setCompleting] = useState<string | null>(null);
  return (
    <div className="grid gap-5">
      <Panel title="Plan a batch">
        <StaffForm
          submitLabel="Plan batch"
          onSubmit={async (form) => {
            const result = await act("/api/admin/batches", { sku: text(form, "sku"), plannedPacks: Number(text(form, "packs")) });
            if (result.ok) state.reload();
            return result;
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pack SKU">
              <input name="sku" className="field" required placeholder="KF-PALLI-100" pattern="[A-Za-z0-9\-]+" />
            </Field>
            <Field label="Packs to make">
              <input name="packs" className="field" type="number" min={1} max={100000} required />
            </Field>
          </div>
        </StaffForm>
      </Panel>
      <Panel title="Batches">
        <Loading state={state} />
        {state.data?.batches.length === 0 ? <p className="text-sm text-ink-soft">No batches yet.</p> : null}
        <ul className="grid gap-3">
          {state.data?.batches.map((batch) => (
            <li key={batch.number} className="rounded-xl border border-line bg-white/60 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{batch.number}</strong> · {batch.sku} × {batch.plannedPacks} planned · recipe v{batch.recipeVersion}
                </span>
                <Pill tone={statusTone(batch.status === "awaiting_qc" ? "pending" : batch.status)}>{label(batch.status)}</Pill>
              </div>
              <p className="text-xs text-ink-soft">
                Planned {when(batch.createdAt)}
                {batch.packsMade != null ? ` · made ${batch.packsMade} packs, loss ${batch.lossGrams ?? 0} g` : ""}
                {batch.lotCode ? ` · lot ${batch.lotCode}` : ""}
                {batch.qcNote ? ` · ${batch.qcNote}` : ""}
              </p>
              {batch.costComplete !== undefined && batch.packsMade != null ? (
                <p className="text-xs">
                  Materials {rupees(batch.materialCostPaise)} · labour {rupees(batch.labourPaise)} · overhead {rupees(batch.overheadPaise)} · per pack {rupees(batch.unitCostPaise)}{" "}
                  {batch.costComplete ? <Pill tone="good">cost complete</Pill> : <Pill tone="warn">cost incomplete</Pill>}
                </p>
              ) : null}
              {batch.materials?.length ? (
                <p className="text-xs text-ink-soft">Issued: {batch.materials.map((row) => `${row.material} ${row.quantity} ${row.unit} (${row.lotCode})`).join(", ")}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {batch.status === "planned" ? <ActionButton label="Start (issue materials)" variant="primary" confirm="Take the materials out of stock for this batch now?" run={() => act(`/api/admin/batches/${batch.number}/start`)} done={state.reload} /> : null}
                {batch.status === "in_progress" ? (
                  <button type="button" className="btn btn-primary !px-4 !py-2 text-sm" onClick={() => setCompleting(batch.number)}>
                    Record packs made
                  </button>
                ) : null}
                {batch.status === "planned" || batch.status === "in_progress" ? (
                  <ActionButton
                    label="Cancel"
                    run={async () => {
                      const reason = window.prompt("Why is the batch cancelled?");
                      return reason ? act(`/api/admin/batches/${batch.number}/cancel`, { reason }) : { ok: false, status: 0, message: "A reason is needed.", data: {} };
                    }}
                    done={state.reload}
                  />
                ) : null}
                {batch.canRelease ? (
                  <>
                    <ActionButton label="Release to stock" variant="primary" confirm="Quality checks passed? The packs become sellable." run={() => act(`/api/admin/batches/${batch.number}/decision`, { release: true, note: window.prompt("Quality note (optional)") ?? undefined })} done={state.reload} />
                    <ActionButton
                      label="Reject"
                      run={async () => {
                        const note = window.prompt("Why is the batch rejected? Its packs will be written off.");
                        return note ? act(`/api/admin/batches/${batch.number}/decision`, { release: false, note }) : { ok: false, status: 0, message: "A reason is needed.", data: {} };
                      }}
                      done={state.reload}
                    />
                  </>
                ) : batch.status === "awaiting_qc" ? (
                  <span className="text-xs text-ink-soft">Waiting for someone with quality approval (not the person who made it).</span>
                ) : null}
              </div>
              {completing === batch.number ? (
                <StaffForm
                  className="mt-3"
                  submitLabel="Save"
                  onSubmit={async (form) => {
                    const labour = toPaise(form.get("labour"));
                    const overhead = toPaise(form.get("overhead"));
                    if (Number.isNaN(labour) || Number.isNaN(overhead)) return "Amounts are rupees and paise, e.g. 500.00.";
                    const result = await act(`/api/admin/batches/${batch.number}/complete`, { packsMade: Number(text(form, "packs")), lotCode: text(form, "lot"), bestBefore: text(form, "bestBefore"), labourPaise: labour, overheadPaise: overhead });
                    if (result.ok) {
                      setCompleting(null);
                      state.reload();
                    }
                    return result;
                  }}
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Good packs made">
                      <input name="packs" className="field" type="number" min={0} required />
                    </Field>
                    <Field label="Finished lot code">
                      <input name="lot" className="field" required pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,39}" />
                    </Field>
                    <Field label="Best before (as printed)">
                      <input name="bestBefore" className="field" type="date" required />
                    </Field>
                    {can("costs.view") ? (
                      <>
                        <Field label="Labour (₹)" hint="Optional. Missing values mark the cost incomplete.">
                          <input name="labour" className="field" inputMode="decimal" />
                        </Field>
                        <Field label="Overhead (₹)" hint="Gas, power, rent share.">
                          <input name="overhead" className="field" inputMode="decimal" />
                        </Field>
                      </>
                    ) : null}
                  </div>
                </StaffForm>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
