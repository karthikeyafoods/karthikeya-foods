"use client";
import { useState } from "react";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, text, toPaise, useCan, useStaffData } from "./kit";

type Price = { revision: number; mrpPaise: number | null; sellingPricePaise: number | null; tradeRatePaise?: number | null } | null;
type Pack = { sku: string; weightGrams: number | null; taxRateBasisPoints: number | null; hsnCode: string | null; livePrice: Price; latestPrice: Price; hasUnpublishedPrice: boolean };
type Product = { slug: string; category: string; publishState: string; publishedRevision: number | null; latestRevision: number | null; name: string | null; hasUnpublishedText: boolean; packs: Pack[] };
type Preview = {
  preview: { name: string; description: string | null; ingredients: string | null; allergens: string[]; storage: string | null; revision: number };
  live: { name: string; description: string | null } | null;
  readiness: { textRevision: number; missingForPublish: string[] };
};

const GST = [0, 500, 1200, 1800];

export function Catalogue() {
  const catalogue = useStaffData<{ products: Product[] }>("/api/admin/catalogue");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Catalogue</h1>
      <p className="max-w-3xl text-sm text-ink-soft">
        Product text and pack prices are saved as drafts. Customers see a change only after the owner publishes it, and the owner can roll back to the previous version.
      </p>
      <Loading state={catalogue} />
      {catalogue.data?.products.map((product) => (
        <section key={product.slug} className="rounded-2xl border border-line bg-white/60">
          <button
            type="button"
            className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left"
            aria-expanded={open === product.slug}
            onClick={() => setOpen(open === product.slug ? null : product.slug)}
          >
            <span>
              <span className="text-lg">{product.name ?? product.slug}</span> <span className="text-xs text-ink-soft">{label(product.category)}</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              <Pill tone={product.publishState === "published" ? "good" : "plain"}>{product.publishState}</Pill>
              {product.hasUnpublishedText ? <Pill tone="warn">text draft</Pill> : null}
              {product.packs.some((pack) => pack.hasUnpublishedPrice) ? <Pill tone="warn">price draft</Pill> : null}
            </span>
          </button>
          {open === product.slug ? <ProductEditor product={product} onChange={catalogue.reload} /> : null}
        </section>
      ))}
    </div>
  );
}

function ProductEditor({ product, onChange }: { product: Product; onChange: () => void }) {
  const can = useCan();
  const preview = useStaffData<Preview>(`/api/admin/catalogue/products/${product.slug}/preview?v=${product.latestRevision}`);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (message: string) => () => {
    setNotice(message);
    onChange();
  };
  const base = `/api/admin/catalogue/products/${product.slug}`;
  const draft = preview.data?.preview;
  return (
    <div className="grid gap-4 border-t border-line p-4">
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Loading state={preview} />
      {draft && preview.data ? (
        <Panel
          title={`Product text · draft ${draft.revision}${product.publishedRevision ? ` · live ${product.publishedRevision}` : ""}`}
          actions={
            <a href={`/products/${product.slug}`} target="_blank" rel="noreferrer" className="text-sm">
              Live page
            </a>
          }
        >
          {preview.data.readiness.missingForPublish.length ? (
            <Notice tone="error">Needed before publishing: {preview.data.readiness.missingForPublish.join(", ")}.</Notice>
          ) : null}
          {can("catalogue.edit_content") ? (
            <StaffForm
              submitLabel="Save as draft"
              onSubmit={async (form) => {
                const list = (name: string) =>
                  text(form, name)
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean);
                const result = await act(`${base}/revisions`, {
                  baseRevision: product.latestRevision,
                  content: {
                    name: text(form, "name"),
                    description: text(form, "description"),
                    ingredients: text(form, "ingredients"),
                    allergens: list("allergens"),
                    storage: text(form, "storage"),
                  },
                });
                if (result.ok) {
                  done(`Saved as draft ${String(result.data.revision)}. Nothing changes for customers until it is published.`)();
                  preview.reload();
                }
                return result;
              }}
              key={draft.revision}
            >
              <Field label="Name">
                <input className="field" name="name" defaultValue={draft.name} required />
              </Field>
              <Field label="Description">
                <textarea className="field min-h-24" name="description" defaultValue={draft.description ?? ""} />
              </Field>
              <Field label="Ingredients">
                <textarea className="field" name="ingredients" defaultValue={draft.ingredients ?? ""} />
              </Field>
              <Field label="Allergens" hint="Comma-separated">
                <input className="field" name="allergens" defaultValue={draft.allergens.join(", ")} />
              </Field>
              <Field label="Storage">
                <input className="field" name="storage" defaultValue={draft.storage ?? ""} />
              </Field>
            </StaffForm>
          ) : (
            <dl className="grid gap-1 text-sm">
              <dt className="font-semibold">Description</dt>
              <dd>{draft.description ?? "—"}</dd>
              <dt className="font-semibold">Ingredients</dt>
              <dd>{draft.ingredients ?? "—"}</dd>
            </dl>
          )}
          {can("catalogue.publish") ? (
            <div className="mt-4 flex flex-wrap items-start gap-2 border-t border-line pt-3">
              <ActionButton
                label={`Publish draft ${draft.revision}`}
                variant="primary"
                disabled={!product.hasUnpublishedText && product.publishState === "published"}
                confirm={`Publish draft ${draft.revision} of ${draft.name} to the website?`}
                run={() => act(`${base}/publish`, { revision: draft.revision })}
                done={done("Published.")}
              />
              {product.publishedRevision ? <RollbackButton path={`${base}/rollback`} what="product text" onDone={done("Rolled back.")} /> : null}
            </div>
          ) : null}
        </Panel>
      ) : null}
      {product.packs.map((pack) => (
        <PackEditor key={pack.sku} pack={pack} onDone={(message) => done(message)()} />
      ))}
    </div>
  );
}

function RollbackButton({ path, what, onDone }: { path: string; what: string; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="btn btn-secondary !px-4 !py-2 text-sm" onClick={() => setAsking(true)}>
        Roll back {what}
      </button>
    );
  return (
    <StaffForm
      submitLabel={`Roll back ${what}`}
      onSubmit={async (form) => {
        const result = await act(path, { reason: text(form, "reason") });
        if (result.ok) {
          setAsking(false);
          onDone();
        }
        return result;
      }}
    >
      <Field label="Why roll back?">
        <input className="field" name="reason" required />
      </Field>
    </StaffForm>
  );
}

function PackEditor({ pack, onDone }: { pack: Pack; onDone: (message: string) => void }) {
  const can = useCan();
  const base = `/api/admin/catalogue/packs/${pack.sku}`;
  const latest = pack.latestPrice;
  const showTrade = latest != null && "tradeRatePaise" in latest;
  return (
    <Panel title={`${pack.sku}${pack.weightGrams ? ` · ${pack.weightGrams} g` : ""}`}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="text-sm">
          <p>
            Live: MRP {rupees(pack.livePrice?.mrpPaise)} · selling {rupees(pack.livePrice?.sellingPricePaise)}
            {pack.livePrice ? ` (rev ${pack.livePrice.revision})` : " (no price published)"}
          </p>
          {pack.hasUnpublishedPrice && latest ? (
            <p className="mt-1 text-ink">
              <Pill tone="warn">draft {latest.revision}</Pill> MRP {rupees(latest.mrpPaise)} · selling {rupees(latest.sellingPricePaise)}
              {showTrade ? ` · trade ${rupees(latest.tradeRatePaise)}` : ""}
            </p>
          ) : null}
          <p className="mt-1">
            GST {pack.taxRateBasisPoints == null ? <Pill tone="bad">not set</Pill> : `${pack.taxRateBasisPoints / 100}%`} · HSN {pack.hsnCode ?? "—"}
          </p>
          {can("catalogue.publish") ? (
            <div className="mt-3 flex flex-wrap items-start gap-2">
              {pack.hasUnpublishedPrice && latest ? (
                <ActionButton
                  label={`Publish price ${latest.revision}`}
                  variant="primary"
                  confirm={`Publish MRP ${rupees(latest.mrpPaise)} and selling price ${rupees(latest.sellingPricePaise)} for ${pack.sku}?`}
                  run={() => act(`${base}/prices/publish`, { revision: latest.revision })}
                  done={() => onDone(`Price for ${pack.sku} published.`)}
                />
              ) : null}
              {pack.livePrice ? <RollbackButton path={`${base}/prices/rollback`} what="price" onDone={() => onDone(`Price for ${pack.sku} rolled back.`)} /> : null}
            </div>
          ) : null}
        </div>
        {can("catalogue.edit_prices") ? (
          <div className="grid gap-4">
            <StaffForm
              submitLabel="Save price draft"
              className="grid-cols-2"
              onSubmit={async (form) => {
                const values = { mrpPaise: toPaise(form.get("mrp")), sellingPricePaise: toPaise(form.get("selling")), tradeRatePaise: toPaise(form.get("trade")) };
                if (Object.values(values).some((value) => Number.isNaN(value))) return "Use rupee amounts like 129 or 129.50.";
                const body: Record<string, unknown> = { baseRevision: latest?.revision ?? null, note: text(form, "note") || undefined };
                for (const [key, value] of Object.entries(values)) if (value != null) body[key] = value;
                const result = await act(`${base}/prices`, body);
                if (result.ok) onDone(`Price draft saved for ${pack.sku}. The owner publishes it.`);
                return result;
              }}
            >
              <Field label="MRP (₹)">
                <input className="field" name="mrp" inputMode="decimal" defaultValue={latest?.mrpPaise != null ? latest.mrpPaise / 100 : ""} />
              </Field>
              <Field label="Selling price (₹)">
                <input className="field" name="selling" inputMode="decimal" defaultValue={latest?.sellingPricePaise != null ? latest.sellingPricePaise / 100 : ""} />
              </Field>
              <Field label="Trade rate (₹)" hint="Private: owner and finance only">
                <input className="field" name="trade" inputMode="decimal" defaultValue={latest?.tradeRatePaise != null ? latest.tradeRatePaise / 100 : ""} />
              </Field>
              <Field label="Note">
                <input className="field" name="note" />
              </Field>
            </StaffForm>
            <StaffForm
              submitLabel="Save GST and HSN"
              className="grid-cols-2"
              onSubmit={async (form) => {
                const result = await act(`${base}/settings`, { taxRateBasisPoints: Number(text(form, "gst")), hsnCode: text(form, "hsn") || null });
                if (result.ok) onDone(`Tax settings saved for ${pack.sku}.`);
                return result;
              }}
            >
              <Field label="GST rate">
                <select className="field" name="gst" defaultValue={pack.taxRateBasisPoints ?? ""} required>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {GST.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate / 100}%
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="HSN code">
                <input className="field" name="hsn" defaultValue={pack.hsnCode ?? ""} pattern="[0-9]{4,8}" />
              </Field>
            </StaffForm>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
