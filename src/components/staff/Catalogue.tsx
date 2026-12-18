"use client";
import { useMemo, useState } from "react";
import { csvRecords } from "@/lib/csv";
import { calculateMargins, formatBp } from "@/lib/margin";
import { act, ActionButton, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, text, toPaise, useCan, useStaffData } from "./kit";

type Price = {
  revision: number;
  mrpPaise: number | null;
  sellingPricePaise: number | null;
  tradeRatePaise?: number | null;
  distributorRatePaise?: number | null;
  minimumPricePaise?: number | null;
} | null;
type Pack = {
  sku: string;
  weightGrams: number | null;
  label: string | null;
  barcode: string | null;
  availableOnline: boolean;
  availableInStore: boolean;
  minStockAlert: number | null;
  plannedPacks: number | null;
  publishState: string;
  taxRateBasisPoints: number | null;
  hsnCode: string | null;
  livePrice: Price;
  latestPrice: Price;
  hasUnpublishedPrice: boolean;
};
type Product = {
  slug: string;
  category: string;
  featured: boolean;
  bestseller: boolean;
  availableOnline: boolean;
  availableInStore: boolean;
  vegType: string | null;
  publishState: string;
  publishedRevision: number | null;
  latestRevision: number | null;
  name: string | null;
  hasUnpublishedText: boolean;
  packs: Pack[];
};
type Category = {
  code: string;
  slug: string;
  name: string;
  nameTe: string | null;
  description: string | null;
  parentCode: string | null;
  sortOrder: number;
  active: boolean;
  productCount: number;
};
type Content = {
  name: string;
  nameTe: string | null;
  description: string | null;
  descriptionTe: string | null;
  ingredients: string | null;
  ingredientsTe: string | null;
  allergens: string[];
  storage: string | null;
  vegType: string | null;
  nutrition: Array<{ label: string; value: string }> | null;
  usage: string | null;
  usageTe: string | null;
  shelfLifeDays: number | null;
  manufacturing: string | null;
  images: string[];
  labelImages: string[];
};
type Preview = { preview: { revision: number }; content: Content; readiness: { textRevision: number; missingForPublish: string[] } };

const GST = [0, 500, 1200, 1800];
const PAGE = 20;
const STANDARD_SIZES = [50, 100, 200, 250, 500, 1000];

export function Catalogue() {
  const can = useCan();
  const catalogue = useStaffData<{ products: Product[] }>("/api/admin/catalogue");
  const categories = useStaffData<{ categories: Category[] }>("/api/admin/catalogue/categories");
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<"products" | "categories" | "plan" | "import" | "margins">("products");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [state, setState] = useState("");
  const [sort, setSort] = useState<"name" | "category" | "state">("category");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const names = useMemo(() => new Map((categories.data?.categories ?? []).map((row) => [row.code, row.name])), [categories.data]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (catalogue.data?.products ?? []).filter(
      (product) =>
        (!q || `${product.name ?? ""} ${product.slug} ${product.packs.map((pack) => `${pack.sku} ${pack.barcode ?? ""}`).join(" ")}`.toLowerCase().includes(q)) &&
        (!category || product.category === category) &&
        (!state || (state === "offline" ? !product.availableOnline : product.publishState === state)),
    );
    const key = (product: Product) => (sort === "name" ? (product.name ?? product.slug) : sort === "state" ? product.publishState : `${names.get(product.category) ?? product.category} ${product.name ?? product.slug}`);
    return list.sort((a, b) => key(a).localeCompare(key(b)));
  }, [catalogue.data, query, category, state, sort, names]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(Math.min(page, pages - 1) * PAGE, Math.min(page, pages - 1) * PAGE + PAGE);
  const reload = () => {
    catalogue.reload();
    categories.reload();
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">Products</h1>
          <p className="max-w-3xl text-sm text-ink-soft">
            Product text and pack prices are saved as drafts. Customers see a change only after it is published, and it can be rolled back. Retailer, distributor and minimum prices and costs never reach the website.
          </p>
        </div>
        {can("catalogue.export_prices") ? (
          <a className="btn btn-secondary !px-4 !py-2 text-sm" href="/api/admin/exports/catalogue">
            Export CSV
          </a>
        ) : null}
      </div>

      <nav aria-label="Products sections" className="flex flex-wrap gap-2">
        {(
          [
            ["products", "Products", true],
            ["categories", "Categories", true],
            ["plan", "Launch plan", true],
            ["import", "Import CSV", can("catalogue.import")],
            ["margins", "Margin calculator", can("catalogue.view_private_prices")],
          ] as const
        )
          .filter(([, , allowed]) => allowed)
          .map(([key, name]) => (
            <button key={key} type="button" aria-pressed={tab === key} className={`btn !px-4 !py-2 text-sm ${tab === key ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab(key)}>
              {name}
            </button>
          ))}
      </nav>

      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {tab === "categories" ? <Categories state={categories} onChange={reload} /> : null}
      {tab === "plan" ? <LaunchPlan products={catalogue.data?.products ?? []} /> : null}
      {tab === "import" ? <ImportCsv onDone={reload} /> : null}
      {tab === "margins" ? <MarginCalculator products={catalogue.data?.products ?? []} /> : null}

      {tab === "products" ? (
        <>
          <div className="grid gap-3 rounded-2xl border border-line bg-white/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Search">
              <input
                className="field"
                type="search"
                value={query}
                placeholder="Name, SKU or barcode"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
            </Field>
            <Field label="Category">
              <select className="field" value={category} onChange={(event) => (setCategory(event.target.value), setPage(0))}>
                <option value="">All categories</option>
                {categories.data?.categories.map((row) => (
                  <option key={row.code} value={row.code}>
                    {row.parentCode ? `— ${row.name}` : row.name}
                    {row.active ? "" : " (closed)"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status">
              <select className="field" value={state} onChange={(event) => (setState(event.target.value), setPage(0))}>
                <option value="">Any</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
                <option value="offline">Not sold online</option>
              </select>
            </Field>
            <Field label="Sort by">
              <select className="field" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
                <option value="category">Category</option>
                <option value="name">Name</option>
                <option value="state">Status</option>
              </select>
            </Field>
          </div>

          {selected.size > 0 && can("catalogue.edit_content") ? (
            <BulkBar
              slugs={[...selected]}
              categories={categories.data?.categories ?? []}
              onDone={(message) => {
                setNotice(message);
                setSelected(new Set());
                reload();
              }}
              onClear={() => setSelected(new Set())}
            />
          ) : null}

          <Loading state={catalogue} />
          <p className="text-sm text-ink-soft" aria-live="polite">
            {rows.length} product{rows.length === 1 ? "" : "s"}
            {rows.length > PAGE ? ` · page ${Math.min(page, pages - 1) + 1} of ${pages}` : ""}
          </p>
          {shown.map((product) => (
            <section key={product.slug} className="rounded-2xl border border-line bg-white/60">
              <div className="flex items-start gap-3 p-4">
                {can("catalogue.edit_content") ? (
                  <input
                    type="checkbox"
                    className="mt-1.5 size-4"
                    aria-label={`Select ${product.name ?? product.slug}`}
                    checked={selected.has(product.slug)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(product.slug);
                      else next.delete(product.slug);
                      setSelected(next);
                    }}
                  />
                ) : null}
                <button
                  type="button"
                  className="flex flex-1 flex-wrap items-center justify-between gap-2 text-left"
                  aria-expanded={open === product.slug}
                  onClick={() => setOpen(open === product.slug ? null : product.slug)}
                >
                  <span>
                    <span className="text-lg">{product.name ?? product.slug}</span>{" "}
                    <span className="text-xs text-ink-soft">
                      {names.get(product.category) ?? label(product.category)} · {product.packs.map((pack) => pack.label ?? (pack.weightGrams ? `${pack.weightGrams} g` : pack.sku)).join(", ")}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <Pill tone={product.publishState === "published" ? "good" : product.publishState === "archived" ? "bad" : "plain"}>{product.publishState}</Pill>
                    {product.featured ? <Pill tone="good">featured</Pill> : null}
                    {product.bestseller ? <Pill tone="good">bestseller</Pill> : null}
                    {!product.availableOnline ? <Pill tone="warn">not online</Pill> : null}
                    {!product.availableInStore ? <Pill tone="warn">not in store</Pill> : null}
                    {product.hasUnpublishedText ? <Pill tone="warn">text draft</Pill> : null}
                    {product.packs.some((pack) => pack.hasUnpublishedPrice) ? <Pill tone="warn">price draft</Pill> : null}
                  </span>
                </button>
              </div>
              {open === product.slug ? <ProductEditor product={product} categories={categories.data?.categories ?? []} onChange={reload} /> : null}
            </section>
          ))}
          {pages > 1 ? (
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-secondary !px-4 !py-2 text-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button type="button" className="btn btn-secondary !px-4 !py-2 text-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function BulkBar({ slugs, categories, onDone, onClear }: { slugs: string[]; categories: Category[]; onDone: (message: string) => void; onClear: () => void }) {
  const can = useCan();
  const run = (changes: Record<string, unknown>) => act("/api/admin/catalogue/bulk", { slugs, changes });
  const button = (name: string, changes: Record<string, unknown>, confirm?: string) => (
    <ActionButton key={name} label={name} confirm={confirm} run={() => run(changes)} done={() => onDone(`${name}: ${slugs.length} product${slugs.length === 1 ? "" : "s"} updated.`)} />
  );
  return (
    <div className="sticky top-2 z-10 grid gap-3 rounded-2xl border border-gold bg-ivory p-4 shadow-sm" role="region" aria-label="Bulk changes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{slugs.length} selected</strong>
        <button type="button" className="text-sm underline" onClick={onClear}>
          Clear selection
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {button("Feature", { featured: true })}
        {button("Unfeature", { featured: false })}
        {button("Mark bestseller", { bestseller: true })}
        {button("Clear bestseller", { bestseller: false })}
        {button("Sell online", { availableOnline: true })}
        {button("Stop online", { availableOnline: false }, `Take ${slugs.length} product(s) off the website? Baskets holding them will be refused at checkout.`)}
        {button("Sell in store", { availableInStore: true })}
        {button("Stop in store", { availableInStore: false })}
        {can("catalogue.publish") ? button("Archive", { archive: true }, `Archive ${slugs.length} product(s)? They leave the website; order history is kept.`) : null}
      </div>
      <StaffForm
        submitLabel="Move to category"
        className="sm:grid-cols-[1fr_auto] sm:items-end"
        onSubmit={async (form) => {
          const result = await run({ categoryCode: text(form, "category") });
          if (result.ok) onDone(`Moved ${slugs.length} product(s).`);
          return result;
        }}
      >
        <Field label="Category">
          <select className="field" name="category" required defaultValue="">
            <option value="" disabled>
              Choose…
            </option>
            {categories
              .filter((row) => row.active)
              .map((row) => (
                <option key={row.code} value={row.code}>
                  {row.parentCode ? `— ${row.name}` : row.name}
                </option>
              ))}
          </select>
        </Field>
      </StaffForm>
    </div>
  );
}

const lines = (form: FormData, name: string) =>
  text(form, name)
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);

function ProductEditor({ product, categories, onChange }: { product: Product; categories: Category[]; onChange: () => void }) {
  const can = useCan();
  const preview = useStaffData<Preview>(`/api/admin/catalogue/products/${product.slug}/preview?v=${product.latestRevision}`);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (message: string) => () => {
    setNotice(message);
    onChange();
  };
  const base = `/api/admin/catalogue/products/${product.slug}`;
  const draft = preview.data?.content;
  const revision = preview.data?.preview.revision;
  const edit = can("catalogue.edit_content");
  return (
    <div className="grid gap-4 border-t border-line p-4">
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Panel title="Where it is sold">
        {edit ? (
          <StaffForm
            submitLabel="Save"
            className="sm:grid-cols-2 lg:grid-cols-3"
            onSubmit={async (form) => {
              const result = await act(`${base}/settings`, {
                categoryCode: text(form, "category"),
                featured: form.get("featured") === "on",
                bestseller: form.get("bestseller") === "on",
                availableOnline: form.get("online") === "on",
                availableInStore: form.get("store") === "on",
              });
              if (result.ok) done("Saved. This applies straight away.")();
              return result;
            }}
            key={JSON.stringify(product)}
          >
            <Field label="Category">
              <select className="field" name="category" defaultValue={product.category}>
                {categories
                  .filter((row) => row.active || row.code === product.category)
                  .map((row) => (
                    <option key={row.code} value={row.code}>
                      {row.parentCode ? `— ${row.name}` : row.name}
                    </option>
                  ))}
              </select>
            </Field>
            <fieldset className="grid gap-2 text-sm">
              <legend className="label">Flags</legend>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="featured" defaultChecked={product.featured} /> Featured
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="bestseller" defaultChecked={product.bestseller} /> Bestseller
              </label>
            </fieldset>
            <fieldset className="grid gap-2 text-sm">
              <legend className="label">Sold</legend>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="online" defaultChecked={product.availableOnline} /> On the website
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="store" defaultChecked={product.availableInStore} /> At store counters
              </label>
            </fieldset>
          </StaffForm>
        ) : (
          <p className="text-sm">
            {product.availableOnline ? "Sold online" : "Not sold online"} · {product.availableInStore ? "sold in store" : "not sold in store"}
          </p>
        )}
      </Panel>

      <Loading state={preview} />
      {draft && preview.data && revision ? (
        <Panel
          title={`Product text · draft ${revision}${product.publishedRevision ? ` · live ${product.publishedRevision}` : ""}`}
          actions={
            <a href={`/products/${product.slug}`} target="_blank" rel="noreferrer" className="text-sm">
              Live page
            </a>
          }
        >
          {preview.data.readiness.missingForPublish.length ? (
            <Notice tone="error">Needed before publishing: {preview.data.readiness.missingForPublish.join(", ")}.</Notice>
          ) : null}
          {edit ? (
            <StaffForm
              submitLabel="Save as draft"
              className="md:grid-cols-2"
              onSubmit={async (form) => {
                const nutrition = lines(form, "nutrition").map((line) => {
                  const at = line.indexOf(":");
                  return at > 0 ? { label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() } : { label: line, value: "" };
                });
                if (nutrition.some((row) => !row.value)) return "Write nutrition as one line per row, like “Energy: 450 kcal”.";
                const days = text(form, "shelfLife");
                const result = await act(`${base}/revisions`, {
                  baseRevision: product.latestRevision,
                  content: {
                    name: text(form, "name"),
                    nameTe: text(form, "nameTe"),
                    description: text(form, "description"),
                    descriptionTe: text(form, "descriptionTe"),
                    ingredients: text(form, "ingredients"),
                    ingredientsTe: text(form, "ingredientsTe"),
                    allergens: text(form, "allergens")
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean),
                    storage: text(form, "storage"),
                    vegType: text(form, "vegType") || null,
                    shelfLifeDays: days ? Number(days) : null,
                    usage: text(form, "usage"),
                    usageTe: text(form, "usageTe"),
                    manufacturing: text(form, "manufacturing"),
                    nutrition: nutrition.length ? nutrition : null,
                    images: lines(form, "images"),
                    labelImages: lines(form, "labelImages"),
                  },
                });
                if (result.ok) {
                  done(`Saved as draft ${String(result.data.revision)}. Nothing changes for customers until it is published.`)();
                  preview.reload();
                }
                return result;
              }}
              key={revision}
            >
              <Field label="Name (English)">
                <input className="field" name="name" defaultValue={draft.name} required />
              </Field>
              <Field label="Name (Telugu)">
                <input className="field" name="nameTe" lang="te" defaultValue={draft.nameTe ?? ""} />
              </Field>
              <Field label="Description (English)">
                <textarea className="field min-h-24" name="description" defaultValue={draft.description ?? ""} />
              </Field>
              <Field label="Description (Telugu)">
                <textarea className="field min-h-24" name="descriptionTe" lang="te" defaultValue={draft.descriptionTe ?? ""} />
              </Field>
              <Field label="Ingredients (English)" hint="As printed on the pack">
                <textarea className="field" name="ingredients" defaultValue={draft.ingredients ?? ""} />
              </Field>
              <Field label="Ingredients (Telugu)">
                <textarea className="field" name="ingredientsTe" lang="te" defaultValue={draft.ingredientsTe ?? ""} />
              </Field>
              <Field label="Allergens" hint="Comma-separated, as declared on the pack">
                <input className="field" name="allergens" defaultValue={draft.allergens.join(", ")} />
              </Field>
              <Field label="Veg or non-veg mark">
                <select className="field" name="vegType" defaultValue={draft.vegType ?? ""}>
                  <option value="">Not confirmed</option>
                  <option value="veg">Vegetarian (green mark)</option>
                  <option value="non_veg">Non-vegetarian (brown mark)</option>
                </select>
              </Field>
              <Field label="Storage">
                <input className="field" name="storage" defaultValue={draft.storage ?? ""} />
              </Field>
              <Field label="Shelf life (days)" hint="Leave blank until confirmed">
                <input className="field" name="shelfLife" type="number" min={1} max={3650} defaultValue={draft.shelfLifeDays ?? ""} />
              </Field>
              <Field label="How to use (English)">
                <textarea className="field" name="usage" defaultValue={draft.usage ?? ""} />
              </Field>
              <Field label="How to use (Telugu)">
                <textarea className="field" name="usageTe" lang="te" defaultValue={draft.usageTe ?? ""} />
              </Field>
              <Field label="Nutrition" hint="One row per line, exactly as on the label, e.g. Energy: 450 kcal">
                <textarea className="field" name="nutrition" defaultValue={(draft.nutrition ?? []).map((row) => `${row.label}: ${row.value}`).join("\n")} />
              </Field>
              <Field label="Manufacturer and licence text" hint="Exactly as printed on the label">
                <textarea className="field" name="manufacturing" defaultValue={draft.manufacturing ?? ""} />
              </Field>
              <Field label="Product photos" hint="One image address per line (https://… or a storage key)">
                <textarea className="field" name="images" defaultValue={draft.images.join("\n")} />
              </Field>
              <Field label="Label artwork (staff only)" hint="One image address per line">
                <textarea className="field" name="labelImages" defaultValue={draft.labelImages.join("\n")} />
              </Field>
            </StaffForm>
          ) : (
            <dl className="grid gap-1 text-sm">
              <dt className="font-semibold">Ingredients</dt>
              <dd>{draft.ingredients ?? "—"}</dd>
              <dt className="font-semibold">Storage</dt>
              <dd>{draft.storage ?? "—"}</dd>
            </dl>
          )}
          {can("catalogue.publish") ? (
            <div className="mt-4 flex flex-wrap items-start gap-2 border-t border-line pt-3">
              <ActionButton
                label={`Publish draft ${revision}`}
                variant="primary"
                disabled={!product.hasUnpublishedText && product.publishState === "published"}
                confirm={`Publish draft ${revision} of ${draft.name} to the website?`}
                run={() => act(`${base}/publish`, { revision })}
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

      {edit ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="Add a pack size">
            <StaffForm
              submitLabel="Add pack"
              className="sm:grid-cols-2"
              onSubmit={async (form) => {
                const size = text(form, "size");
                const weightGrams = Number(size === "custom" ? text(form, "custom") : size);
                if (!Number.isInteger(weightGrams) || weightGrams <= 0) return "Choose a size or enter whole grams.";
                const result = await act(`${base}/packs`, { sku: text(form, "sku"), weightGrams, label: text(form, "label") || null, barcode: text(form, "barcode") || null });
                if (result.ok) done(`Pack ${String(result.data.sku)} added as a draft with no price.`)();
                return result;
              }}
            >
              <Field label="Size">
                <select className="field" name="size" required defaultValue="">
                  <option value="" disabled>
                    Choose…
                  </option>
                  {STANDARD_SIZES.map((grams) => (
                    <option key={grams} value={grams}>
                      {grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`}
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
              </Field>
              <Field label="Custom weight (g)">
                <input className="field" name="custom" type="number" min={1} />
              </Field>
              <Field label="SKU" hint="e.g. KF-PALLI-250">
                <input className="field uppercase" name="sku" required pattern="[A-Za-z0-9]+(\-[A-Za-z0-9]+)*" />
              </Field>
              <Field label="Barcode">
                <input className="field" name="barcode" pattern="[0-9A-Za-z\-]{4,32}" />
              </Field>
              <Field label="Size label" hint="Optional, e.g. Family pack">
                <input className="field" name="label" maxLength={40} />
              </Field>
            </StaffForm>
          </Panel>
          <Panel title="Duplicate this product">
            <StaffForm
              submitLabel="Make a draft copy"
              onSubmit={async (form) => {
                const result = await act(`${base}/duplicate`, { slug: text(form, "slug"), name: text(form, "name") });
                if (result.ok) done(`Copied as ${String(result.data.slug)} (draft). New SKUs: ${(result.data.skus as string[]).join(", ")}.`)();
                return result;
              }}
            >
              <p className="text-sm text-ink-soft">Copies the newest text and prices as drafts. Barcodes, stock and costs are not copied.</p>
              <Field label="New name">
                <input className="field" name="name" required />
              </Field>
              <Field label="New web address" hint="Lower-case words with hyphens; it never changes after printing">
                <input className="field" name="slug" required pattern="[a-z0-9]+(\-[a-z0-9]+)*" />
              </Field>
            </StaffForm>
          </Panel>
        </div>
      ) : null}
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
  const showPrivate = can("catalogue.view_private_prices");
  const rupeeValue = (paise: number | null | undefined) => (paise != null ? paise / 100 : "");
  return (
    <Panel title={`${pack.sku}${pack.weightGrams ? ` · ${pack.label ?? `${pack.weightGrams} g`}` : ""}${pack.publishState === "archived" ? " · archived" : ""}`}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="text-sm">
          <p>
            Live: MRP {rupees(pack.livePrice?.mrpPaise)} · selling {rupees(pack.livePrice?.sellingPricePaise)}
            {pack.livePrice ? ` (rev ${pack.livePrice.revision})` : " (no price published)"}
          </p>
          {pack.hasUnpublishedPrice && latest ? (
            <p className="mt-1 text-ink">
              <Pill tone="warn">draft {latest.revision}</Pill> MRP {rupees(latest.mrpPaise)} · selling {rupees(latest.sellingPricePaise)}
              {showPrivate && latest.tradeRatePaise != null ? ` · retailer ${rupees(latest.tradeRatePaise)}` : ""}
            </p>
          ) : null}
          <p className="mt-1">
            GST {pack.taxRateBasisPoints == null ? <Pill tone="bad">not set</Pill> : `${pack.taxRateBasisPoints / 100}%`} · HSN {pack.hsnCode ?? "—"} · barcode {pack.barcode ?? "—"}
          </p>
          <p className="mt-1">
            {pack.availableOnline ? "Online" : <Pill tone="warn">not online</Pill>} · {pack.availableInStore ? "in store" : <Pill tone="warn">not in store</Pill>}
            {pack.minStockAlert != null ? ` · alert at ${pack.minStockAlert} packs` : ""}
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
              <ActionButton
                label={pack.publishState === "archived" ? "Restore pack" : "Archive pack"}
                confirm={pack.publishState === "archived" ? undefined : `Archive ${pack.sku}? It stops selling everywhere; history is kept.`}
                run={() => act(`${base}/details`, { archived: pack.publishState !== "archived" })}
                done={() => onDone(`${pack.sku} ${pack.publishState === "archived" ? "restored as a draft" : "archived"}.`)}
              />
            </div>
          ) : null}
        </div>
        <div className="grid gap-4">
          {can("catalogue.edit_prices") ? (
            <StaffForm
              submitLabel="Save price draft"
              className="grid-cols-2"
              onSubmit={async (form) => {
                const values: Record<string, number | null> = { mrpPaise: toPaise(form.get("mrp")), sellingPricePaise: toPaise(form.get("selling")) };
                if (showPrivate) {
                  values.tradeRatePaise = toPaise(form.get("trade"));
                  values.distributorRatePaise = toPaise(form.get("distributor"));
                  values.minimumPricePaise = toPaise(form.get("minimum"));
                }
                if (Object.values(values).some((value) => Number.isNaN(value))) return "Use rupee amounts like 129 or 129.50.";
                const body: Record<string, unknown> = { baseRevision: latest?.revision ?? null, note: text(form, "note") || undefined };
                for (const [key, value] of Object.entries(values)) if (value != null) body[key] = value;
                const result = await act(`${base}/prices`, body);
                if (result.ok) onDone(`Price draft saved for ${pack.sku}. It goes live when published.`);
                return result;
              }}
            >
              <Field label="MRP (₹)">
                <input className="field" name="mrp" inputMode="decimal" defaultValue={rupeeValue(latest?.mrpPaise)} />
              </Field>
              <Field label="Selling price (₹)">
                <input className="field" name="selling" inputMode="decimal" defaultValue={rupeeValue(latest?.sellingPricePaise)} />
              </Field>
              {showPrivate ? (
                <>
                  <Field label="Retailer price (₹)" hint="Private">
                    <input className="field" name="trade" inputMode="decimal" defaultValue={rupeeValue(latest?.tradeRatePaise)} />
                  </Field>
                  <Field label="Distributor price (₹)" hint="Private">
                    <input className="field" name="distributor" inputMode="decimal" defaultValue={rupeeValue(latest?.distributorRatePaise)} />
                  </Field>
                  <Field label="Minimum counter price (₹)" hint="Private; below this needs a manager">
                    <input className="field" name="minimum" inputMode="decimal" defaultValue={rupeeValue(latest?.minimumPricePaise)} />
                  </Field>
                </>
              ) : null}
              <Field label="Note">
                <input className="field" name="note" />
              </Field>
            </StaffForm>
          ) : null}
          {can("catalogue.edit_prices") ? (
            <StaffForm
              submitLabel="Save GST and HSN"
              className="grid-cols-2"
              onSubmit={async (form) => {
                const result = await act(`${base}/settings`, { taxRateBasisPoints: Number(text(form, "gst")), hsnCode: text(form, "hsn") || null });
                if (result.ok) onDone(`Tax settings saved for ${pack.sku}.`);
                return result;
              }}
            >
              <Field label="GST rate" hint="Confirm with your accountant">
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
          ) : null}
          {can("catalogue.edit_content") ? (
            <StaffForm
              submitLabel="Save pack details"
              className="grid-cols-2"
              onSubmit={async (form) => {
                const alert = text(form, "alert");
                const result = await act(`${base}/details`, {
                  barcode: text(form, "barcode") || null,
                  label: text(form, "label") || null,
                  availableOnline: form.get("online") === "on",
                  availableInStore: form.get("store") === "on",
                  minStockAlert: alert ? Number(alert) : null,
                });
                if (result.ok) onDone(`Details saved for ${pack.sku}.`);
                return result;
              }}
              key={JSON.stringify(pack)}
            >
              <Field label="Barcode">
                <input className="field" name="barcode" defaultValue={pack.barcode ?? ""} pattern="[0-9A-Za-z\-]{4,32}" />
              </Field>
              <Field label="Size label">
                <input className="field" name="label" defaultValue={pack.label ?? ""} maxLength={40} />
              </Field>
              <Field label="Low-stock alert (packs)">
                <input className="field" name="alert" type="number" min={0} defaultValue={pack.minStockAlert ?? ""} />
              </Field>
              <fieldset className="grid gap-1 text-sm">
                <legend className="label">Sold</legend>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="online" defaultChecked={pack.availableOnline} /> Online
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="store" defaultChecked={pack.availableInStore} /> In store
                </label>
              </fieldset>
            </StaffForm>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

function Categories({ state, onChange }: { state: ReturnType<typeof useStaffData<{ categories: Category[] }>>; onChange: () => void }) {
  const can = useCan();
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rows = state.data?.categories ?? [];
  const parents = rows.filter((row) => !row.parentCode);
  const ordered = parents.flatMap((parent) => [parent, ...rows.filter((row) => row.parentCode === parent.code)]);
  const orphans = rows.filter((row) => row.parentCode && !parents.some((parent) => parent.code === row.parentCode));
  const edit = can("catalogue.edit_content");
  const fields = (row?: Category) => (
    <>
      <Field label="Name (English)">
        <input className="field" name="name" required defaultValue={row?.name ?? ""} maxLength={80} />
      </Field>
      <Field label="Name (Telugu)">
        <input className="field" name="nameTe" lang="te" defaultValue={row?.nameTe ?? ""} maxLength={80} />
      </Field>
      <Field label="Web address" hint="Shop page: /shop/<this>">
        <input className="field" name="slug" required defaultValue={row?.slug ?? ""} pattern="[a-z0-9]+(\-[a-z0-9]+)*" />
      </Field>
      <Field label="Inside">
        <select className="field" name="parent" defaultValue={row?.parentCode ?? ""}>
          <option value="">Top level</option>
          {parents
            .filter((parent) => parent.code !== row?.code)
            .map((parent) => (
              <option key={parent.code} value={parent.code}>
                {parent.name}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Order" hint="Lower comes first">
        <input className="field" name="order" type="number" min={0} max={10000} defaultValue={row?.sortOrder ?? 100} />
      </Field>
      <Field label="Customer description">
        <textarea className="field" name="description" defaultValue={row?.description ?? ""} maxLength={500} />
      </Field>
    </>
  );
  const body = (form: FormData) => ({
    name: text(form, "name"),
    nameTe: text(form, "nameTe") || null,
    slug: text(form, "slug"),
    parentCode: text(form, "parent") || null,
    sortOrder: Number(text(form, "order") || 0),
    description: text(form, "description") || null,
  });
  return (
    <div className="grid gap-4">
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Loading state={state} />
      <Panel title="Categories">
        <p className="mb-3 text-sm text-ink-soft">A category appears on the website once it has a published product. Closing one hides it and its products from customers.</p>
        <ul className="divide-y divide-line">
          {[...ordered, ...orphans].map((row) => (
            <li key={row.code} className={`py-3 ${row.parentCode ? "pl-6" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{row.name}</strong>
                  {row.nameTe ? (
                    <span lang="te" className="ml-2 text-ink-soft">
                      {row.nameTe}
                    </span>
                  ) : null}{" "}
                  <span className="text-xs text-ink-soft">
                    /shop/{row.slug} · {row.productCount} product{row.productCount === 1 ? "" : "s"}
                  </span>{" "}
                  {row.active ? null : <Pill tone="bad">closed</Pill>}
                  {row.description ? null : <Pill tone="warn">no description</Pill>}
                </span>
                {edit ? (
                  <span className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-secondary !px-3 !py-1.5 text-sm" onClick={() => setEditing(editing === row.code ? null : row.code)}>
                      {editing === row.code ? "Cancel" : "Edit"}
                    </button>
                    <ActionButton
                      label={row.active ? "Close" : "Reopen"}
                      confirm={row.active ? `Close ${row.name}? Its products disappear from the website until it is reopened.` : undefined}
                      run={() => act(`/api/admin/catalogue/categories/${row.code}`, { active: !row.active })}
                      done={() => {
                        setNotice(`${row.name} ${row.active ? "closed" : "reopened"}.`);
                        onChange();
                      }}
                    />
                  </span>
                ) : null}
              </div>
              {editing === row.code ? (
                <div className="mt-3">
                  <StaffForm
                    submitLabel="Save category"
                    className="sm:grid-cols-2"
                    onSubmit={async (form) => {
                      const result = await act(`/api/admin/catalogue/categories/${row.code}`, body(form));
                      if (result.ok) {
                        setEditing(null);
                        setNotice(`${text(form, "name")} saved.`);
                        onChange();
                      }
                      return result;
                    }}
                  >
                    {fields(row)}
                  </StaffForm>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
      {edit ? (
        <Panel title="Add a category">
          <StaffForm
            submitLabel="Add category"
            className="sm:grid-cols-2"
            onSubmit={async (form) => {
              const result = await act("/api/admin/catalogue/categories", { code: text(form, "code").toLowerCase(), ...body(form) });
              if (result.ok) {
                setNotice(`${text(form, "name")} added.`);
                onChange();
              }
              return result;
            }}
          >
            <Field label="Code" hint="Short internal name, e.g. sweet_pickles">
              <input className="field" name="code" required pattern="[a-z][a-z0-9_]{1,30}" />
            </Field>
            {fields()}
          </StaffForm>
        </Panel>
      ) : null}
    </div>
  );
}

/** Numeric columns in the import file; prices are in rupees in the file and sent as paise. */
const RUPEE_COLUMNS: Record<string, string> = { mrp: "mrpPaise", selling: "sellingPricePaise", retailer: "tradeRatePaise", distributor: "distributorRatePaise", minimum: "minimumPricePaise" };
const TEMPLATE = "sku,slug,name,nameTe,category,weightGrams,label,barcode,vegType,ingredients,allergens,storage,shelfLifeDays,mrp,selling,retailer,distributor,minimum,plannedPacks\n";

type ImportResult = { row: number; sku: string; ok: boolean; action?: string; reason?: string };

function ImportCsv({ onDone }: { onDone: () => void }) {
  const [rows, setRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [results, setResults] = useState<{ dryRun: boolean; created: number; results: ImportResult[] } | null>(null);
  const read = (csv: string) => {
    setResults(null);
    setProblem(null);
    const records = csvRecords(csv);
    if (records.length === 0) return setProblem("The file has no rows under the header.");
    const converted: Array<Record<string, unknown>> = [];
    for (const [index, record] of records.entries()) {
      const row: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(record)) {
        if (value === "") continue;
        if (RUPEE_COLUMNS[key]) {
          const paise = toPaise(value);
          if (paise == null || Number.isNaN(paise)) return setProblem(`Row ${index + 1}: ${key} must be a rupee amount like 129 or 129.50.`);
          row[RUPEE_COLUMNS[key]] = paise;
        } else if (["weightGrams", "plannedPacks", "shelfLifeDays"].includes(key)) {
          const number = Number(value);
          if (!Number.isInteger(number)) return setProblem(`Row ${index + 1}: ${key} must be a whole number.`);
          row[key] = number;
        } else if (key === "allergens" || key === "aliases") row[key] = value.split(/[;|]/).map((item) => item.trim()).filter(Boolean);
        else row[key] = value;
      }
      converted.push(row);
    }
    setRows(converted);
  };
  const send = async (dryRun: boolean) => {
    const result = await act("/api/admin/catalogue/import", { dryRun, rows });
    if (result.ok) setResults(result.data as typeof results);
    if (result.ok && !dryRun && (result.data.created as number) > 0) onDone();
    return result;
  };
  const allGood = results?.results.every((row) => row.ok);
  return (
    <Panel title="Import products from CSV">
      <div className="grid gap-3 text-sm">
        <p className="text-ink-soft">
          Every product arrives as a <strong>draft</strong>; nothing reaches customers until it is published. Prices are in rupees. Separate allergens with “;”. Existing SKUs are left alone, so the
          same file can be imported again safely. If any row has a problem, nothing is imported.
        </p>
        <a className="w-fit text-sm" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="product-import-template.csv">
          Download the template
        </a>
        <Field label="CSV file">
          <input className="field" type="file" accept=".csv,text/csv" onChange={async (event) => event.target.files?.[0] && read(await event.target.files[0].text())} />
        </Field>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
        {rows ? (
          <div className="flex flex-wrap gap-2">
            <ActionButton label={`Check ${rows.length} row${rows.length === 1 ? "" : "s"}`} run={() => send(true)} />
            {results?.dryRun && allGood && results.results.some((row) => row.action === "create") ? (
              <ActionButton
                label={`Import ${results.results.filter((row) => row.action === "create").length} as drafts`}
                variant="primary"
                confirm="Import these products as drafts?"
                run={() => send(false)}
              />
            ) : null}
          </div>
        ) : null}
        {results ? (
          <>
            {!results.dryRun ? <Notice tone="ok">Imported {results.created} product(s) as drafts.</Notice> : null}
            {results.dryRun && !allGood ? <Notice tone="error">Fix the rows marked below and choose the file again. Nothing was imported.</Notice> : null}
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-line">
                    <th className="py-1 pr-3">Row</th>
                    <th className="py-1 pr-3">SKU</th>
                    <th className="py-1">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {results.results.map((row) => (
                    <tr key={row.row} className="border-b border-line/60">
                      <td className="py-1 pr-3">{row.row}</td>
                      <td className="py-1 pr-3 font-mono">{row.sku || "—"}</td>
                      <td className="py-1">{row.ok ? (row.action === "create" ? <Pill tone="good">new draft</Pill> : <Pill>already there</Pill>) : <span className="text-red-800">{row.reason}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </div>
    </Panel>
  );
}

function MarginCalculator({ products }: { products: Product[] }) {
  const can = useCan();
  const settings = useStaffData<{ settings: { retailer_margin_bp: { value: number | null } } }>("/api/admin/settings");
  const saved = settings.data?.settings.retailer_margin_bp.value ?? 2500;
  const [input, setInput] = useState({ mrp: "", selling: "", cost: "", gst: "", margin: "" });
  const paise = (value: string) => {
    const amount = toPaise(value);
    return amount == null || Number.isNaN(amount) ? null : amount;
  };
  const mrpPaise = paise(input.mrp);
  const marginBp = input.margin === "" ? saved : Math.round(Number(input.margin) * 100);
  const result =
    mrpPaise != null && mrpPaise > 0 && Number.isFinite(marginBp) && marginBp >= 0 && marginBp < 10_000
      ? calculateMargins({
          mrpPaise,
          sellingPricePaise: paise(input.selling),
          unitCostPaise: paise(input.cost),
          gstBp: input.gst === "" ? null : Number(input.gst),
          retailerMarginBp: marginBp,
        })
      : null;
  const priced = products.flatMap((product) => product.packs.filter((pack) => pack.latestPrice?.mrpPaise != null).map((pack) => ({ product, pack })));
  const set = (key: keyof typeof input) => (event: { target: { value: string } }) => setInput({ ...input, [key]: event.target.value });
  return (
    <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
      <Panel title="Margin calculator">
        <div className="grid gap-3 text-sm">
          <p className="text-ink-soft">
            <strong>Margin</strong> is profit as a share of the selling price. <strong>Markup</strong> is profit as a share of cost. A 25% margin on MRP is a 33.3% markup for the retailer. Profit is
            worked out after GST, because GST is not income. Nothing is guessed: leave a box empty if you do not know it yet.
          </p>
          {priced.length ? (
            <Field label="Start from a pack">
              <select
                className="field"
                defaultValue=""
                onChange={(event) => {
                  const found = priced.find(({ pack }) => pack.sku === event.target.value);
                  if (!found) return;
                  const price = found.pack.latestPrice!;
                  setInput({
                    ...input,
                    mrp: price.mrpPaise != null ? String(price.mrpPaise / 100) : "",
                    selling: price.sellingPricePaise != null ? String(price.sellingPricePaise / 100) : "",
                    gst: found.pack.taxRateBasisPoints != null ? String(found.pack.taxRateBasisPoints) : "",
                  });
                }}
              >
                <option value="">Choose a pack…</option>
                {priced.map(({ product, pack }) => (
                  <option key={pack.sku} value={pack.sku}>
                    {product.name ?? product.slug} · {pack.sku}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="MRP (₹, incl. GST)">
              <input className="field" inputMode="decimal" value={input.mrp} onChange={set("mrp")} />
            </Field>
            <Field label="Our selling price (₹)" hint="Blank = MRP">
              <input className="field" inputMode="decimal" value={input.selling} onChange={set("selling")} />
            </Field>
            <Field label="Unit cost (₹)" hint="Ingredients, packing and labour per pack">
              <input className="field" inputMode="decimal" value={input.cost} onChange={set("cost")} />
            </Field>
            <Field label="GST rate">
              <select className="field" value={input.gst} onChange={set("gst")}>
                <option value="">Not confirmed</option>
                {GST.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate / 100}%
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Retailer margin on MRP (%)" hint={`Default ${saved / 100}%`}>
              <input className="field" inputMode="decimal" value={input.margin} placeholder={String(saved / 100)} onChange={set("margin")} />
            </Field>
          </div>
          {result ? (
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-xl bg-ivory-deep p-3">
              <dt>Retailer buys at</dt>
              <dd className="text-right font-semibold">{rupees(result.retailerPricePaise)}</dd>
              <dt>Retailer keeps (margin {formatBp(result.retailerMarginBp)})</dt>
              <dd className="text-right">{rupees(result.retailerMarginPaise)}</dd>
              <dt>Same profit as markup</dt>
              <dd className="text-right">{formatBp(result.retailerMarkupBp)}</dd>
              {result.direct ? (
                <>
                  <dt>Our profit per pack sold direct (after GST)</dt>
                  <dd className="text-right">
                    {rupees(result.direct.profitPaise)} · margin {formatBp(result.direct.marginBp)} · markup {formatBp(result.direct.markupBp)}
                  </dd>
                </>
              ) : null}
              {result.wholesale ? (
                <>
                  <dt>Our profit per pack sold to a retailer (after GST)</dt>
                  <dd className={`text-right ${result.wholesale.profitPaise < 0 ? "text-red-800" : ""}`}>
                    {rupees(result.wholesale.profitPaise)} · margin {formatBp(result.wholesale.marginBp)} · markup {formatBp(result.wholesale.markupBp)}
                  </dd>
                </>
              ) : null}
              {result.incomplete.length ? (
                <dd className="col-span-2 text-ink-soft">Our profit is not shown until these are known: {result.incomplete.join(", ")}.</dd>
              ) : null}
            </dl>
          ) : (
            <p className="text-ink-soft">Enter an MRP to see the results.</p>
          )}
        </div>
      </Panel>
      {can("settings.manage") ? (
        <Panel title="Default retailer margin">
          <StaffForm
            submitLabel="Save default"
            onSubmit={async (form) => {
              const percent = Number(text(form, "percent"));
              if (!Number.isFinite(percent)) return "Enter a percentage like 25.";
              const result = await act("/api/admin/settings", { key: "retailer_margin_bp", value: Math.round(percent * 100) });
              if (result.ok) settings.reload();
              return result;
            }}
            key={saved}
          >
            <Field label="Retailer margin on MRP (%)" hint="Used for new retailer prices and this calculator">
              <input className="field" name="percent" inputMode="decimal" defaultValue={saved / 100} required />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}
    </div>
  );
}

/** Planned packs per product. Planning only: stock exists only when a released lot is received. */
function LaunchPlan({ products }: { products: Product[] }) {
  const rows = products.flatMap((product) => product.packs.filter((pack) => pack.plannedPacks != null && pack.plannedPacks > 0).map((pack) => ({ product, pack })));
  const packs = rows.reduce((sum, row) => sum + (row.pack.plannedPacks ?? 0), 0);
  const grams = rows.reduce((sum, row) => sum + (row.pack.plannedPacks ?? 0) * (row.pack.weightGrams ?? 0), 0);
  const held = products.filter((product) => product.category === "podi" && product.packs.every((pack) => !pack.plannedPacks));
  return (
    <Panel title="Launch plan">
      <div className="grid gap-3 text-sm">
        <Notice>Planning numbers only. They are not stock and nothing can be sold from them; stock appears when a batch is received and released in Inventory.</Notice>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-line">
                <th className="py-1 pr-3">Product</th>
                <th className="py-1 pr-3">Pack</th>
                <th className="py-1 pr-3 text-right">Planned packs</th>
                <th className="py-1 text-right">Weight</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ product, pack }) => (
                <tr key={pack.sku} className="border-b border-line/60">
                  <td className="py-1 pr-3">
                    {product.name ?? product.slug} <span className="text-xs text-ink-soft">({product.publishState})</span>
                  </td>
                  <td className="py-1 pr-3 font-mono">{pack.sku}</td>
                  <td className="py-1 pr-3 text-right">{pack.plannedPacks}</td>
                  <td className="py-1 text-right">{(((pack.plannedPacks ?? 0) * (pack.weightGrams ?? 0)) / 1000).toFixed(1)} kg</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className="py-2 pr-3">
                  {rows.length} product{rows.length === 1 ? "" : "s"}
                </td>
                <td />
                <td className="py-2 pr-3 text-right">{packs}</td>
                <td className="py-2 text-right">{(grams / 1000).toFixed(1)} kg</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {held.length ? <p className="text-ink-soft">Not in this batch: {held.map((product) => product.name ?? product.slug).join(", ")}.</p> : null}
      </div>
    </Panel>
  );
}
