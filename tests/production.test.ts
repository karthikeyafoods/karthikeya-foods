/**
 * Phases 8 and 9: materials, confidential recipes, production batches,
 * purchasing and trade (retailers and distributors).
 * Every material, recipe quantity, supplier, account and amount is TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createStaff, staffIdentity, type StaffIdentity } from "@/lib/auth/staff";
import { financeEvents, staffUsers, variants } from "@/lib/db/schema";
import { draftPrice, publishPrice, staffCatalogue } from "@/lib/catalogue-store";
import { recordCollection } from "@/lib/store/finance";
import { availableUnits } from "@/lib/store/inventory";
import { approveRecipe, batchNeeds, cancelBatch, changeMaterialStock, completeBatch, decideBatch, decideMaterialLot, listBatches, listMaterials, listRecipes, planBatch, receiveMaterialLot, saveMaterial, saveRecipe, startBatch } from "@/lib/store/production";
import { createPurchaseOrder, decidePurchaseOrder, listPurchaseOrders, listSuppliers, paySupplier, receiveGoods, recordSupplierInvoice, returnToSupplier, reverseSupplierEntry, saveSupplier, supplierStatement } from "@/lib/store/purchasing";
import { createTradeOrder, listTradeAccounts, saveTradeAccount, tradeStatement } from "@/lib/store/trade";
import { freshDb } from "./helpers";
import { readyStore } from "./store-fixture";

const now = new Date("2026-12-10T06:00:00Z");
let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let admin: StaffIdentity;
let maker: StaffIdentity;
let accountant: StaffIdentity;

beforeAll(async () => {
  handle = await freshDb();
  const { owner: created } = await readyStore(handle.db);
  const [row] = await handle.db.select().from(staffUsers).where(eq(staffUsers.id, created.id));
  owner = await staffIdentity(handle.db, row);
  const make = (email: string, role: string) => createStaff(handle.db, { email, name: email.split("@")[0], role: role as "admin", password: "a-long-test-password" }, owner);
  admin = await make("admin@kf.test", "admin");
  maker = await make("maker@kf.test", "production");
  accountant = await make("accounts@kf.test", "accountant");
});
afterAll(() => handle.close());

describe("materials and quality release", () => {
  it("keeps received material unusable until someone else releases it", async () => {
    expect(await saveMaterial(handle.db, admin, { code: "test-nut", name: "TEST groundnut", kind: "raw", unit: "g", minStock: 1000 }, { create: true })).toEqual({ ok: true, code: "TEST-NUT" });
    expect(await saveMaterial(handle.db, admin, { code: "TEST-POUCH", name: "TEST 100 g pouch", kind: "packaging", unit: "pcs" }, { create: true })).toMatchObject({ ok: true });
    expect(await saveMaterial(handle.db, admin, { code: "TEST-NUT", name: "dup", kind: "raw", unit: "g" }, { create: true })).toMatchObject({ ok: false, code: "duplicate_code" });
    expect(await receiveMaterialLot(handle.db, admin, { materialCode: "TEST-NUT", lotCode: "N-1", quantity: 5000, costPaise: 60_000, bestBefore: "2027-03-01" })).toMatchObject({ ok: false, code: "reason_required" });
    expect(await receiveMaterialLot(handle.db, admin, { materialCode: "TEST-NUT", lotCode: "N-1", quantity: 5000, costPaise: 60_000, bestBefore: "2027-03-01", reason: "TEST opening count" })).toEqual({ ok: true, lotCode: "N-1" });
    expect(await receiveMaterialLot(handle.db, admin, { materialCode: "TEST-POUCH", lotCode: "P-1", quantity: 500, reason: "TEST opening count" })).toMatchObject({ ok: true });
    let nut = (await listMaterials(handle.db, owner, now)).find((row) => row.code === "TEST-NUT")!;
    expect(nut).toMatchObject({ usable: 0, pendingQc: 5000, low: true });
    expect(await decideMaterialLot(handle.db, admin, "N-1", { release: true })).toMatchObject({ ok: false, code: "self_approval" });
    expect(await decideMaterialLot(handle.db, owner, "N-1", { release: true })).toEqual({ ok: true, state: "released" });
    expect(await decideMaterialLot(handle.db, owner, "P-1", { release: true })).toMatchObject({ ok: true });
    expect(await decideMaterialLot(handle.db, owner, "N-1", { release: true })).toMatchObject({ ok: false, code: "wrong_state" });
    nut = (await listMaterials(handle.db, owner, now)).find((row) => row.code === "TEST-NUT")!;
    expect(nut).toMatchObject({ usable: 5000, pendingQc: 0, low: false });
    // Lot costs only for people who may see costs.
    const seenByMaker = (await listMaterials(handle.db, maker, now)).find((row) => row.code === "TEST-NUT")!;
    expect(JSON.stringify(seenByMaker)).not.toMatch(/costPaise/);
  });
});

describe("recipes and production batches", () => {
  it("refuses to plan without an approved recipe, and never lets an author approve their own", async () => {
    expect(await planBatch(handle.db, maker, { sku: "KF-PALLI-100", plannedPacks: 10 })).toMatchObject({ ok: false, code: "no_recipe" });
    expect(await saveRecipe(handle.db, admin, "palli-karam-podi", { yieldGrams: 1000, lines: [{ materialCode: "TEST-NUT", quantity: 1100 }, { materialCode: "TEST-POUCH", quantity: 10 }], method: "TEST method" })).toEqual({ ok: true, version: 1 });
    expect(await approveRecipe(handle.db, admin, "palli-karam-podi", 1)).toMatchObject({ ok: false, code: "self_approval" });
    expect(await approveRecipe(handle.db, owner, "palli-karam-podi", 1)).toEqual({ ok: true });
    // Production staff see that a recipe exists, not its quantities or method.
    const seen = await listRecipes(handle.db, maker);
    expect(seen[0]).toMatchObject({ slug: "palli-karam-podi", version: 1, status: "approved" });
    expect(seen[0]).not.toHaveProperty("lines");
    expect(seen[0]).not.toHaveProperty("method");
    expect((await listRecipes(handle.db, admin))[0].lines).toHaveLength(2);
  });

  it("issues materials earliest-expiry first, all or nothing, and makes an unreleased lot", async () => {
    // A second, earlier-expiring lot with no recorded cost.
    await receiveMaterialLot(handle.db, admin, { materialCode: "TEST-NUT", lotCode: "N-0", quantity: 300, bestBefore: "2027-01-15", reason: "TEST opening count" });
    await decideMaterialLot(handle.db, owner, "N-0", { release: true });
    const big = await planBatch(handle.db, maker, { sku: "KF-PALLI-100", plannedPacks: 100 });
    if (!big.ok) throw new Error(big.message);
    expect((await batchNeeds(handle.db, big.number, now))?.find((row) => row.materialCode === "TEST-NUT")).toMatchObject({ needed: 11_000, usable: 5300, short: 5700 });
    expect(await startBatch(handle.db, maker, big.number, now)).toMatchObject({ ok: false, code: "not_enough_stock" });
    expect((await listMaterials(handle.db, owner, now)).find((row) => row.code === "TEST-NUT")!.usable).toBe(5300);
    expect(await cancelBatch(handle.db, maker, big.number, "TEST too big")).toEqual({ ok: true });

    const batch = await planBatch(handle.db, maker, { sku: "KF-PALLI-100", plannedPacks: 20 });
    if (!batch.ok) throw new Error(batch.message);
    expect(await startBatch(handle.db, maker, batch.number, now)).toEqual({ ok: true });
    const issued = (await listBatches(handle.db, admin)).find((row) => row.number === batch.number)!;
    // 20 × 100 g from a 1000 g recipe = scale 2: 2200 g nut (300 from N-0 first, then 1900 from N-1) and 20 pouches.
    expect(issued.materials).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ lotCode: "N-0", quantity: 300 }),
        expect.objectContaining({ lotCode: "N-1", quantity: 1900 }),
        expect.objectContaining({ lotCode: "P-1", quantity: 20 }),
      ]),
    );
    expect((await listBatches(handle.db, maker))[0]).not.toHaveProperty("materials");

    const done = await completeBatch(handle.db, maker, batch.number, { packsMade: 19, lotCode: "PK-BATCH-1", bestBefore: "2027-06-30", labourPaise: 50_000 }, now);
    // N-0 and P-1 have no cost, and overhead was not entered: the cost is flagged incomplete.
    expect(done).toMatchObject({ ok: true, costComplete: false, unitCostPaise: null });
    const [pack] = await handle.db.select().from(variants).where(eq(variants.sku, "KF-PALLI-100"));
    const before = (await availableUnits(handle.db, [pack.id], now)).get(pack.id)!;
    // Not sellable until quality releases it, and not by the person who completed it.
    expect(await decideBatch(handle.db, maker, batch.number, { release: true })).toMatchObject({ ok: false, code: "self_approval" });
    const row = (await listBatches(handle.db, owner)).find((item) => item.number === batch.number)!;
    expect(row).toMatchObject({ status: "awaiting_qc", packsMade: 19, lossGrams: 100, canRelease: true, costComplete: false });
    expect(await decideBatch(handle.db, owner, batch.number, { release: true, note: "TEST taste and seal ok" })).toEqual({ ok: true, status: "released" });
    expect((await availableUnits(handle.db, [pack.id], now)).get(pack.id)).toBe(before + 19);
  });

  it("rejecting a batch writes its packs off", async () => {
    const batch = await planBatch(handle.db, maker, { sku: "KF-PALLI-100", plannedPacks: 5 });
    if (!batch.ok) throw new Error(batch.message);
    await startBatch(handle.db, maker, batch.number, now);
    await completeBatch(handle.db, maker, batch.number, { packsMade: 5, lotCode: "PK-BATCH-2", bestBefore: "2027-06-30" }, now);
    expect(await decideBatch(handle.db, owner, batch.number, { release: false })).toMatchObject({ ok: false, code: "reason_required" });
    expect(await decideBatch(handle.db, owner, batch.number, { release: false, note: "TEST seal failure" })).toEqual({ ok: true, status: "rejected" });
    expect(await changeMaterialStock(handle.db, admin, "N-1", { kind: "write_off", quantity: 1, reason: "" })).toMatchObject({ ok: false, code: "reason_required" });
  });
});

describe("purchasing", () => {
  it("orders, receives in parts, invoices, pays once, reverses and returns", async () => {
    expect(await saveSupplier(handle.db, accountant, { code: "test-mill", name: "TEST Mill", paymentTermsDays: 15, gstin: "bad" }, { create: true })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await saveSupplier(handle.db, accountant, { code: "test-mill", name: "TEST Mill", paymentTermsDays: 15 }, { create: true })).toEqual({ ok: true, code: "TEST-MILL" });
    const po = await createPurchaseOrder(handle.db, accountant, { supplierCode: "TEST-MILL", lines: [{ materialCode: "TEST-NUT", quantity: 10_000, linePaise: 120_000, gstBp: 500 }] });
    if (!po.ok) throw new Error(po.message);
    const line = { materialCode: "TEST-NUT", quantity: 4000, lotCode: "N-PO-1", bestBefore: "2027-05-01" };
    expect(await receiveGoods(handle.db, accountant, { supplierCode: "TEST-MILL", purchaseOrderNumber: po.number, lines: [line] })).toMatchObject({ ok: false, code: "wrong_state" });
    expect(await decidePurchaseOrder(handle.db, accountant, po.number, { action: "approve" })).toEqual({ ok: true, status: "approved" });
    const first = await receiveGoods(handle.db, accountant, { supplierCode: "TEST-MILL", purchaseOrderNumber: po.number, receivedOn: "2026-12-10", lines: [line] });
    expect(first).toMatchObject({ ok: true, lots: ["N-PO-1"] });
    let order = (await listPurchaseOrders(handle.db)).find((row) => row.number === po.number)!;
    expect(order).toMatchObject({ status: "partly_received", totalPaise: 126_000 });
    // The lot cost is the order price for what arrived (4000 of 10000 × ₹1200), and it waits for quality.
    const lot = (await listMaterials(handle.db, owner, now)).find((row) => row.code === "TEST-NUT")!.lots.find((item) => item.lotCode === "N-PO-1")!;
    expect(lot).toMatchObject({ state: "pending_qc", costPaise: 48_000 });
    expect(await decidePurchaseOrder(handle.db, accountant, po.number, { action: "cancel", reason: "TEST" })).toMatchObject({ ok: false, code: "wrong_state" });
    await receiveGoods(handle.db, accountant, { supplierCode: "TEST-MILL", purchaseOrderNumber: po.number, lines: [{ ...line, quantity: 6000, lotCode: "N-PO-2" }] });
    order = (await listPurchaseOrders(handle.db)).find((row) => row.number === po.number)!;
    expect(order.status).toBe("received");

    const invoice = { supplierCode: "TEST-MILL", invoiceNumber: "TEST/INV/1", invoiceDate: "2026-12-10", taxablePaise: 120_000, taxPaise: 6_000 };
    expect(await recordSupplierInvoice(handle.db, accountant, invoice)).toEqual({ ok: true });
    expect(await recordSupplierInvoice(handle.db, accountant, invoice)).toMatchObject({ ok: false, code: "duplicate_reference" });
    const pay = { supplierCode: "TEST-MILL", amountPaise: 100_000, paidOn: "2026-12-12", method: "bank", reference: "TESTUTR001", invoiceNumber: "TEST/INV/1" };
    expect(await paySupplier(handle.db, accountant, pay)).toEqual({ ok: true, replayed: false });
    expect(await paySupplier(handle.db, accountant, pay)).toEqual({ ok: true, replayed: true });
    expect(await paySupplier(handle.db, accountant, { ...pay, amountPaise: 5 })).toMatchObject({ ok: false, code: "duplicate_reference" });
    const ledger = await handle.db.select().from(financeEvents).where(eq(financeEvents.kind, "supplier_payment"));
    expect(ledger.map((row) => row.amountPaise)).toEqual([-100_000]);
    expect((await listSuppliers(handle.db)).find((row) => row.code === "TEST-MILL")!.owedPaise).toBe(26_000);

    expect(await reverseSupplierEntry(handle.db, accountant, "supplier-pay:TEST-MILL:TESTUTR001", "TEST wrong amount")).toEqual({ ok: true });
    expect(await reverseSupplierEntry(handle.db, accountant, "supplier-pay:TEST-MILL:TESTUTR001", "again")).toMatchObject({ ok: false, code: "already_reversed" });
    expect((await handle.db.select().from(financeEvents).where(eq(financeEvents.kind, "supplier_payment"))).reduce((sum, row) => sum + row.amountPaise, 0)).toBe(0);

    await decideMaterialLot(handle.db, owner, "N-PO-1", { release: true });
    expect(await returnToSupplier(handle.db, accountant, { lotCode: "N-PO-1", quantity: 500, amountPaise: 6_000, reason: "TEST damp sacks" })).toMatchObject({ ok: true });
    expect(await returnToSupplier(handle.db, accountant, { lotCode: "N-PO-1", quantity: 99_999, amountPaise: 1, reason: "TEST" })).toMatchObject({ ok: false, code: "not_enough_stock" });
    const statement = await supplierStatement(handle.db, "TEST-MILL");
    expect(statement?.balancePaise).toBe(126_000 - 6_000);
    expect(statement?.lines.map((row) => row.kind)).toEqual(["invoice", "payment", "payment", "debit_note"]);
  });
});

describe("retailers and distributors", () => {
  it("invoices at the private trade price within the credit limit, once per reference", async () => {
    // A published trade price for one pack (TEST values).
    const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === "palli-karam-podi")!;
    const price = await draftPrice(handle.db, owner, "KF-PALLI-100", { baseRevision: row.packs[0].latestPrice!.revision, mrpPaise: 13_900, sellingPricePaise: 12_900, tradeRatePaise: 10_425, distributorRatePaise: 9_500, note: "TEST trade price" });
    if (!price.ok) throw new Error(price.message);
    await publishPrice(handle.db, owner, "KF-PALLI-100", price.revision);

    expect(await saveTradeAccount(handle.db, accountant, { code: "test-shop", name: "TEST Shop", kind: "retailer" }, { create: true })).toEqual({ ok: true, code: "TEST-SHOP" });
    const order = { accountCode: "TEST-SHOP", clientReference: "TEST-PO-1", lines: [{ sku: "KF-PALLI-100", quantity: 4 }] };
    expect(await createTradeOrder(handle.db, accountant, order, now)).toMatchObject({ ok: false, code: "no_credit" });
    await saveTradeAccount(handle.db, accountant, { code: "TEST-SHOP", creditLimitPaise: 50_000, paymentTermsDays: 7 }, { create: false });
    expect(await createTradeOrder(handle.db, accountant, { ...order, lines: [{ sku: "KF-HORSE-100", quantity: 1 }] }, now)).toMatchObject({ ok: false, code: "not_purchasable" });
    const first = await createTradeOrder(handle.db, accountant, order, now);
    expect(first).toMatchObject({ ok: true, totalPaise: 41_700, replayed: false });
    expect(await createTradeOrder(handle.db, accountant, order, now)).toMatchObject({ ok: true, totalPaise: 41_700, replayed: true });
    expect(await createTradeOrder(handle.db, accountant, { ...order, clientReference: "TEST-PO-2" }, now)).toMatchObject({ ok: false, code: "credit_limit" });
    if (!first.ok) return;
    const ledger = (await handle.db.select().from(financeEvents)).filter((row) => row.reference.startsWith("trade:"));
    expect(ledger.map((row) => [row.kind, row.amountPaise])).toEqual([["credit_invoice", 41_700]]);

    expect(await recordCollection(handle.db, accountant, first.reference, { amountPaise: 20_000, effectiveDate: "2026-12-15", receiptReference: "TESTUTR-R1" })).toMatchObject({ ok: true, outstandingPaise: 21_700 });
    const statement = await tradeStatement(handle.db, "TEST-SHOP", new Date("2026-12-20T06:00:00Z"));
    expect(statement).toMatchObject({ balancePaise: 21_700, availableCreditPaise: 28_300 });
    expect(statement?.overdue).toEqual([expect.objectContaining({ owedPaise: 21_700, dueOn: "2026-12-17" })]);
    expect((await listTradeAccounts(handle.db))[0].outstandingPaise).toBe(21_700);
  });
});
