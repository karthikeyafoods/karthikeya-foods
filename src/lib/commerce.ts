/**
 * Offline and marketplace order import (retail, wholesale, phone). Still kept
 * in memory; Phase 4 moves it onto the orders table with the staff app.
 * Website checkout, payments, tracking and refunds live in src/lib/store/.
 */
type ImportRow = {
  channel: string;
  externalOrderId: string;
  sku: string;
  amountPaise: number;
  saleDate: string;
};

const GLOBAL_KEY = "__karthikeyaFoodsImports";

function state(): { imports: Map<string, ImportRow> } {
  const g = globalThis as typeof globalThis & { [GLOBAL_KEY]?: { imports: Map<string, ImportRow> } };
  g[GLOBAL_KEY] ??= { imports: new Map() };
  return g[GLOBAL_KEY];
}

export function resetForTests(): void {
  state().imports.clear();
}

export function importChannelOrders(rows: unknown, dryRun: boolean) {
  if (!Array.isArray(rows)) {
    return { ok: false as const, status: 400, code: "invalid_fields", message: "Rows must be an array." };
  }
  const staged: Array<{ ok: true; key: string; row: ImportRow } | { ok: false; externalOrderId: string; reason: string }> = [];
  for (const raw of rows) {
    const row = raw as Partial<ImportRow>;
    const externalOrderId = typeof row.externalOrderId === "string" ? row.externalOrderId : "";
    if (!row.channel || !externalOrderId || !row.sku || !row.saleDate || !Number.isInteger(row.amountPaise)) {
      staged.push({
        ok: false,
        externalOrderId,
        reason: "Each row needs a channel, external order id, SKU, sale date, and an integer amount in paise.",
      });
      continue;
    }
    const key = `${row.channel}::${externalOrderId}`;
    if (state().imports.has(key) || staged.some((item) => item.ok && item.key === key)) {
      staged.push({ ok: false, externalOrderId, reason: "Duplicate channel order." });
      continue;
    }
    staged.push({
      ok: true,
      key,
      row: {
        channel: row.channel,
        externalOrderId,
        sku: row.sku,
        amountPaise: row.amountPaise as number,
        saleDate: row.saleDate,
      },
    });
  }
  if (!dryRun) {
    for (const item of staged) {
      if (item.ok) state().imports.set(item.key, item.row);
    }
  }
  return {
    ok: true as const,
    dryRun,
    committed: dryRun ? 0 : staged.filter((item) => item.ok).length,
    results: staged.map((item) =>
      item.ok
        ? { ok: true, externalOrderId: item.row.externalOrderId }
        : { ok: false, externalOrderId: item.externalOrderId, reason: item.reason },
    ),
  };
}

export function importCount(): number {
  return state().imports.size;
}
