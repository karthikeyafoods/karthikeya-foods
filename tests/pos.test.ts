import { queueCounts, searchOrders, staffOrderDetail } from "@/lib/store/staff-orders";
import { saveTradeAccount, outstandingFor } from "@/lib/store/trade";
import { paidOrder } from "./store-fixture";
/**
 * Phases 6 and 7: stock at locations, transfers, and store counter billing.
 * All stores, people and amounts are TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createStaff, staffIdentity, type StaffIdentity } from "@/lib/auth/staff";
import { staffUsers } from "@/lib/db/schema";
import { financeEvents, orders, posBills, stockMovements } from "@/lib/db/schema";
import { availableUnits, changeLotStock, listLots } from "@/lib/store/inventory";
import { variants } from "@/lib/db/schema";
import { createLocation, saveCounter, listLocations } from "@/lib/store/locations";
import { closeShift, completeBill, counterCatalogue, daySettlement, financialYear, holdBill, heldBills, moveCash, myCounters, openShift, receipt, returnGoods, voidHeldBill } from "@/lib/store/pos";
import { buildReport } from "@/lib/store/reports";
import { decideTransfer, dispatchTransfer, listTransfers, receiveTransfer, requestTransfer, shelf, stockOverview } from "@/lib/store/stores";
import { draftPrice, publishPrice, staffCatalogue } from "@/lib/catalogue-store";
import { freshDb } from "./helpers";
import { readyStore } from "./store-fixture";

const now = new Date("2026-12-10T06:00:00Z"); // 11:30 IST
let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let manager: StaffIdentity;
let cashier: StaffIdentity;
let otherCashier: StaffIdentity;
let storeA: string;
let storeB: string;
let counterA: string;

const key = (n: number) => `test-till-key-${String(n).padStart(6, "0")}`;


beforeAll(async () => {
  handle = await freshDb();
  const { owner: created } = await readyStore(handle.db);
  const [row] = await handle.db.select().from(staffUsers).where(eq(staffUsers.id, created.id));
  owner = await staffIdentity(handle.db, row);
  const a = await createLocation(handle.db, owner, { code: "TEST-STORE-A", name: "TEST Store A", kind: "store", invoicePrefix: "TSA" }, now);
  const b = await createLocation(handle.db, owner, { code: "TEST-STORE-B", name: "TEST Store B", kind: "store" }, now);
  if (!a.ok || !b.ok) throw new Error("locations");
  storeA = a.location.id;
  storeB = b.location.id;
  await saveCounter(handle.db, owner, "TEST-STORE-A", { code: "C1", name: "Counter 1" });
  counterA = (await listLocations(handle.db, owner)).find((row) => row.code === "TEST-STORE-A")!.counters[0].id;
  const make = (email: string, role: string, locationIds: string[]) =>
    createStaff(handle.db, { email, name: email.split("@")[0], role: role as "cashier", password: "a-long-test-password", locationIds }, owner);
  manager = await make("manager@kf.test", "store_manager", [storeA]);
  cashier = await make("cashier@kf.test", "cashier", [storeA]);
  otherCashier = await make("cashier-b@kf.test", "cashier", [storeB]);
});
afterAll(() => handle.close());

describe("stock at locations and transfers", () => {
  it("keeps the website's main stock separate and moves stock only through approval, dispatch and receipt", async () => {
    const before = (await listLots(handle.db)).find((lot) => lot.lotCode === "PK-EARLY")!.onHand;
    const asked = await requestTransfer(handle.db, manager, { from: "MAIN", to: "TEST-STORE-A", lines: [{ sku: "KF-PALLI-100", quantity: 6 }] });
    expect(asked).toMatchObject({ ok: true });
    if (!asked.ok) return;
    // The store manager cannot approve stock leaving main stock; nor dispatch before approval.
    expect(await decideTransfer(handle.db, manager, asked.number, { approve: true })).toMatchObject({ ok: false, code: "location_forbidden" });
    expect(await dispatchTransfer(handle.db, owner, asked.number, now)).toMatchObject({ ok: false, code: "wrong_state" });
    expect(await decideTransfer(handle.db, owner, asked.number, { approve: true })).toMatchObject({ ok: true, status: "approved" });
    expect(await dispatchTransfer(handle.db, owner, asked.number, now)).toMatchObject({ ok: true });
    expect(await dispatchTransfer(handle.db, owner, asked.number, now)).toMatchObject({ ok: false, code: "wrong_state" });
    // Earliest expiry first: both PK-EARLY packs left main stock, then 4 of PK-LATE.
    const lots = await listLots(handle.db);
    expect(lots.find((lot) => lot.lotCode === "PK-EARLY")!.onHand).toBe(before - 2);
    expect(lots.find((lot) => lot.lotCode === "PK-LATE")!.onHand).toBe(6);
    // In transit: on nobody's shelf yet.
    expect(await shelf(handle.db, storeA)).toEqual([]);
    // Another store's cashier cannot receive it.
    expect(await receiveTransfer(handle.db, otherCashier, asked.number, { lines: [{ sku: "KF-PALLI-100", received: 6 }] })).toMatchObject({ ok: false, code: "location_forbidden" });
    expect(await receiveTransfer(handle.db, manager, asked.number, { lines: [{ sku: "KF-PALLI-100", received: 9 }] })).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await receiveTransfer(handle.db, manager, asked.number, { lines: [{ sku: "KF-PALLI-100", received: 5, damaged: 1 }], note: "TEST one jar cracked" }, now)).toEqual({ ok: true, short: 0, damaged: 1 });
    const storeShelf = await shelf(handle.db, storeA);
    expect(storeShelf.reduce((sum, lot) => sum + lot.onHand, 0)).toBe(5);
    // The website can sell only main stock: 12 − 6 sent = 6, never the store's 5.
    const [palli] = await handle.db.select().from(variants).where(eq(variants.sku, "KF-PALLI-100"));
    expect((await availableUnits(handle.db, [palli.id], now)).get(palli.id)).toBe(6);
    expect(storeShelf[0].lotCode).toBe("PK-EARLY");
    const list = await listTransfers(handle.db, manager);
    expect(list[0]).toMatchObject({ status: "received", from: { code: "MAIN" }, to: { code: "TEST-STORE-A" }, lines: [{ sku: "KF-PALLI-100", quantity: 6, received: 5, damaged: 1, short: 0 }] });
    expect(await listTransfers(handle.db, otherCashier)).toEqual([]);
  });

  it("refuses to send more than the source has, and leaves nothing half-moved", async () => {
    const asked = await requestTransfer(handle.db, owner, { from: "MAIN", to: "TEST-STORE-B", lines: [{ sku: "KF-PALLI-100", quantity: 2 }, { sku: "KF-HORSE-100", quantity: 50 }] });
    if (!asked.ok) throw new Error(asked.message);
    // The owner requested it; a Super Admin may approve their own.
    expect(await decideTransfer(handle.db, owner, asked.number, { approve: true })).toMatchObject({ ok: true });
    const movements = (await handle.db.select().from(stockMovements)).length;
    expect(await dispatchTransfer(handle.db, owner, asked.number, now)).toMatchObject({ ok: false, code: "not_enough_stock" });
    expect((await handle.db.select().from(stockMovements)).length).toBe(movements);
    expect(await requestTransfer(handle.db, manager, { from: "TEST-STORE-B", to: "MAIN", lines: [{ sku: "KF-PALLI-100", quantity: 1 }] })).toMatchObject({ ok: false, code: "location_forbidden" });
  });

  it("shows stock by place, only the places a person may see", async () => {
    const all = await stockOverview(handle.db, owner, now);
    expect(all.places.map((place) => place.code)).toEqual(["MAIN", "TEST-STORE-A", "TEST-STORE-B"]);
    const palli = all.packs.find((pack) => pack.sku === "KF-PALLI-100")!;
    expect(palli.cells.find((cell) => cell.place === "TEST-STORE-A")).toMatchObject({ onHand: 5, sellable: 5 });
    const mine = await stockOverview(handle.db, manager, now);
    expect(mine.places.map((place) => place.code)).toEqual(["TEST-STORE-A"]);
  });

  it("does not mark a lot written off while a store still holds packs from it", async () => {
    const early = (await listLots(handle.db)).find((lot) => lot.lotCode === "PK-EARLY")!;
    expect(early.onHand).toBe(0);
    // PK-LATE: write off all of main stock; the store does not hold PK-LATE yet, so it closes.
    expect(await changeLotStock(handle.db, owner, "PK-EARLY", { kind: "adjust", quantity: 1, reason: "TEST recount" })).toMatchObject({ ok: true, onHand: 1 });
    expect(await changeLotStock(handle.db, owner, "PK-EARLY", { kind: "write_off", quantity: 1, reason: "TEST damaged" })).toMatchObject({ ok: true, onHand: 0 });
    expect((await listLots(handle.db)).find((lot) => lot.lotCode === "PK-EARLY")!.state).toBe("released");
  });
});

describe("store counter billing", () => {
  it("works out the Indian financial year", () => {
    expect(financialYear("2026-12-10")).toBe("2026-27");
    expect(financialYear("2027-03-31")).toBe("2026-27");
    expect(financialYear("2027-04-01")).toBe("2027-28");
  });

  it("opens one shift per counter, only at an assigned store", async () => {
    expect(await myCounters(handle.db, otherCashier)).toEqual([]);
    expect(await openShift(handle.db, otherCashier, { counterId: counterA, openingCashPaise: 0 })).toMatchObject({ ok: false, code: "location_forbidden" });
    expect(await openShift(handle.db, cashier, { counterId: counterA, openingCashPaise: 50_000 }, now)).toMatchObject({ ok: true });
    expect(await openShift(handle.db, manager, { counterId: counterA, openingCashPaise: 0 }, now)).toMatchObject({ ok: false, code: "shift_open" });
  });

  it("lists what the store can sell with its own stock, never private prices", async () => {
    const items = await counterCatalogue(handle.db, storeA, "palli", now);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ sku: "KF-PALLI-100", pricePaise: 12_900, inStock: 5 });
    expect(JSON.stringify(items)).not.toMatch(/retailer|distributor|minimum|cost/i);
  });

  it("completes a bill once: one invoice, stock taken once, income recorded once", async () => {
    const body = { clientKey: key(1), cart: [{ sku: "KF-PALLI-100", quantity: 2 }], payments: [{ method: "cash", amountPaise: 25_800, tenderedPaise: 30_000 }] };
    const first = await completeBill(handle.db, cashier, body, now);
    expect(first).toMatchObject({ ok: true, invoiceNumber: "TSA/2026-27/00001", totalPaise: 25_800, changePaise: 4_200, replayed: false });
    const again = await completeBill(handle.db, cashier, body, now);
    expect(again).toMatchObject({ ok: true, invoiceNumber: "TSA/2026-27/00001", replayed: true, changePaise: 4_200 });
    expect((await shelf(handle.db, storeA)).reduce((sum, lot) => sum + lot.onHand, 0)).toBe(3);
    const [order] = await handle.db.select().from(orders).where(eq(orders.externalOrderId, "TSA/2026-27/00001"));
    expect(order).toMatchObject({ channel: "retail", paymentStatus: "paid", fulfilmentSource: "counter", locationId: storeA, grandTotalPaise: 25_800 });
    const ledger = await handle.db.select().from(financeEvents).where(eq(financeEvents.orderId, order.id));
    expect(ledger.map((row) => [row.kind, row.amountPaise])).toEqual([["collection", 25_800]]);
    // Reports count the counter sale once, as retail net of GST (5%): 25,800 → 24,571.
    const report = await buildReport(handle.db, "sales", { from: "2026-12-10", to: "2026-12-10", channel: null, sku: null, campaign: null });
    const values = report.values as { total: Record<string, number | null>; byChannel: Record<string, Record<string, number | null>> };
    expect(values.byChannel.retail.paidOrders).toBe(1);
    expect(values.byChannel.retail.netMerchandiseSalesPaise).toBe(24_571);
  });

  it("numbers invoices in sequence and rejects bad payments", async () => {
    expect(await completeBill(handle.db, cashier, { clientKey: key(2), cart: [{ sku: "KF-PALLI-100", quantity: 1 }], payments: [{ method: "cash", amountPaise: 10_000 }] }, now)).toMatchObject({ ok: false, code: "amount_mismatch" });
    expect(await completeBill(handle.db, cashier, { clientKey: key(2), cart: [{ sku: "KF-PALLI-100", quantity: 1 }], payments: [{ method: "upi", amountPaise: 12_900, status: "pending" }] }, now)).toMatchObject({ ok: false, code: "payment_pending" });
    expect(await completeBill(handle.db, cashier, { clientKey: key(2), cart: [{ sku: "KF-PALLI-100", quantity: 1 }], payments: [{ method: "credit", amountPaise: 12_900 }] }, now)).toMatchObject({ ok: false, code: "invalid_fields" });
    expect(await completeBill(handle.db, cashier, { clientKey: key(2), cart: [{ sku: "KF-HORSE-100", quantity: 1 }], payments: [{ method: "cash", amountPaise: 12_000 }] }, now)).toMatchObject({ ok: false, code: "not_enough_stock" });
    // Split: a failed card attempt is kept but does not count; UPI + cash pays.
    const split = await completeBill(
      handle.db,
      cashier,
      {
        clientKey: key(3),
        cart: [{ sku: "KF-PALLI-100", quantity: 1 }],
        payments: [
          { method: "card", amountPaise: 12_900, status: "failed", reference: "TEST-DECLINED" },
          { method: "upi", amountPaise: 10_000, status: "confirmed", reference: "TEST-UPI-1" },
          { method: "cash", amountPaise: 2_900 },
        ],
      },
      now,
    );
    expect(split).toMatchObject({ ok: true, invoiceNumber: "TSA/2026-27/00002" });
    const printed = await receipt(handle.db, cashier, "TSA/2026-27/00002");
    expect(printed?.payments.map((p) => [p.method, p.status])).toEqual([["card", "failed"], ["upi", "confirmed"], ["cash", "confirmed"]]);
    expect(await receipt(handle.db, otherCashier, "TSA/2026-27/00002")).toBeNull();
  });

  it("limits discounts by role", async () => {
    const cart = [{ sku: "KF-PALLI-100", quantity: 1, discountPaise: 1_000 }];
    expect(await completeBill(handle.db, otherCashier, { clientKey: key(4), cart, payments: [{ method: "cash", amountPaise: 11_900 }] }, now)).toMatchObject({ ok: false, code: "no_shift" });
    // No minimum price set: there is no agreed limit, so a cashier cannot discount.
    expect(await completeBill(handle.db, cashier, { clientKey: key(4), cart, payments: [{ method: "cash", amountPaise: 11_900 }] }, now)).toMatchObject({ ok: false, code: "below_minimum_price" });
    // With a TEST minimum price of ₹119, a ₹10 discount is within the limit and ₹20 is not.
    const row = (await staffCatalogue(handle.db, true)).find((item) => item.slug === "palli-karam-podi")!;
    const price = await draftPrice(handle.db, owner, "KF-PALLI-100", { baseRevision: row.packs[0].latestPrice!.revision, minimumPricePaise: 11_900, note: "TEST minimum" });
    if (!price.ok) throw new Error(price.message);
    expect(await publishPrice(handle.db, owner, "KF-PALLI-100", price.revision)).toMatchObject({ ok: true });
    const tooMuch = [{ sku: "KF-PALLI-100", quantity: 1, discountPaise: 2_000 }];
    expect(await completeBill(handle.db, cashier, { clientKey: key(4), cart: tooMuch, payments: [{ method: "cash", amountPaise: 10_900 }] }, now)).toMatchObject({ ok: false, code: "below_minimum_price" });
    expect((await completeBill(handle.db, cashier, { clientKey: key(4), cart, payments: [{ method: "cash", amountPaise: 11_900 }] }, now)).ok).toBe(true);
  });

  it("holds, resumes and voids bills", async () => {
    const held = await holdBill(handle.db, cashier, { cart: [{ sku: "KF-PALLI-100", quantity: 1 }], label: "TEST customer in blue" });
    if (!held.ok) throw new Error(held.message);
    expect((await heldBills(handle.db, cashier)).map((bill) => bill.label)).toEqual(["TEST customer in blue"]);
    // Holding does not take stock.
    expect((await shelf(handle.db, storeA)).reduce((sum, lot) => sum + lot.onHand, 0)).toBe(1);
    expect(await closeShift(handle.db, cashier, { countedCashPaise: 0 })).toMatchObject({ ok: false, code: "held_bills" });
    const resumed = await completeBill(handle.db, cashier, { clientKey: key(5), heldBillId: held.billId, cart: [{ sku: "KF-PALLI-100", quantity: 1 }], payments: [{ method: "cash", amountPaise: 12_900 }] }, now);
    expect(resumed).toMatchObject({ ok: true, invoiceNumber: "TSA/2026-27/00004" });
    expect(await heldBills(handle.db, cashier)).toEqual([]);
    const other = await holdBill(handle.db, cashier, { cart: [{ sku: "KF-HORSE-100", quantity: 1 }] });
    if (!other.ok) throw new Error(other.message);
    expect(await voidHeldBill(handle.db, cashier, other.billId, "")).toMatchObject({ ok: false, code: "reason_required" });
    expect(await voidHeldBill(handle.db, cashier, other.billId, "TEST customer left")).toEqual({ ok: true });
  });

  it("takes returns (manager only), never more than sold, and puts good packs back", async () => {
    const body = { lines: [{ sku: "KF-PALLI-100", quantity: 1, restock: true }], refundMethod: "cash", reason: "TEST wrong flavour" };
    expect(await returnGoods(handle.db, cashier, "TSA/2026-27/00001", body, now)).toMatchObject({ ok: false, code: "forbidden" });
    // The manager has no shift of their own yet.
    expect(await returnGoods(handle.db, manager, "TSA/2026-27/00001", body, now)).toMatchObject({ ok: false, code: "no_shift" });
  });

  it("moves cash, closes the shift with a counted drawer, and settles the day", async () => {
    expect(await moveCash(handle.db, cashier, { kind: "pay_out", amountPaise: 500, reason: "" })).toMatchObject({ ok: false, code: "reason_required" });
    expect(await moveCash(handle.db, cashier, { kind: "pay_out", amountPaise: 500, reason: "TEST tea" })).toEqual({ ok: true });
    // Opening 500.00 + cash sales 258.00 + 29.00 + 119.00 + 129.00 − 5.00 = 1030.00
    expect(await closeShift(handle.db, cashier, { countedCashPaise: 103_000 - 100 })).toMatchObject({ ok: false, code: "reason_required" });
    expect(await closeShift(handle.db, cashier, { countedCashPaise: 103_000 - 100, note: "TEST one rupee short" }, now)).toMatchObject({ ok: true, expectedCashPaise: 103_000, differencePaise: -100 });
    const day = await daySettlement(handle.db, manager, storeA, "2026-12-10");
    if (!day.ok) throw new Error(day.message);
    expect(day).toMatchObject({ bills: 4, salesPaise: 25_800 + 12_900 + 11_900 + 12_900, byMethod: { cash: 25_800 + 2_900 + 11_900 + 12_900, upi: 10_000, card: 0, credit: 0 } });
    expect(day.shifts[0]).toMatchObject({ differencePaise: -100, note: "TEST one rupee short" });
    expect(await daySettlement(handle.db, otherCashier, storeA, "2026-12-10")).toMatchObject({ ok: false, code: "location_forbidden" });
  });

  it("refunds a return against the bill and records it once", async () => {
    expect(await openShift(handle.db, manager, { counterId: counterA, openingCashPaise: 20_000 }, now)).toMatchObject({ ok: true });
    const body = { lines: [{ sku: "KF-PALLI-100", quantity: 1, restock: true }], refundMethod: "cash", reason: "TEST wrong flavour" };
    const done = await returnGoods(handle.db, manager, "TSA/2026-27/00001", body, now);
    expect(done).toMatchObject({ ok: true, number: "RT-TSA/2026-27/00001-1", amountPaise: 12_900 });
    expect(await returnGoods(handle.db, manager, "TSA/2026-27/00001", { ...body, lines: [{ sku: "KF-PALLI-100", quantity: 2, restock: false }] }, now)).toMatchObject({ ok: false, code: "over_return" });
    expect((await shelf(handle.db, storeA)).reduce((sum, lot) => sum + lot.onHand, 0)).toBe(1);
    const [order] = await handle.db.select().from(orders).where(eq(orders.externalOrderId, "TSA/2026-27/00001"));
    expect(order.refundStatus).toBe("partial");
    const ledger = await handle.db.select().from(financeEvents).where(eq(financeEvents.orderId, order.id));
    expect(ledger.map((row) => [row.kind, row.amountPaise]).sort()).toEqual([["collection", 25_800], ["refund", -12_900]]);
    const bills = await handle.db.select().from(posBills).where(eq(posBills.status, "completed"));
    expect(new Set(bills.map((bill) => bill.invoiceNumber)).size).toBe(bills.length);
  });
});

describe("store boundaries", () => {
  it("excludes website orders from assigned locations, counts and detail", async () => {
    const ref = await paidOrder(handle.db, [{sku:"KF-PALLI-100",quantity:1}],now);
    expect((await queueCounts(handle.db)).to_pack).toBeGreaterThan(0);
    expect((await queueCounts(handle.db,[storeA])).to_pack).toBe(0);
    expect(await searchOrders(handle.db,{},100,[])).toEqual([]);
    expect(await searchOrders(handle.db,{},100,[storeB])).toEqual([]);
    expect((await searchOrders(handle.db,{},100,[storeA])).length).toBeGreaterThan(0);
    expect(await staffOrderDetail(handle.db,ref,now,[storeA])).toBeNull();
  });
  it("requires explicit counter assignment at multi-counter stores", async () => {
    await saveCounter(handle.db, owner, "TEST-STORE-A", {code:"C2",name:"Counter 2"});
    expect(await myCounters(handle.db,cashier)).toEqual([]);
    const assigned = {...cashier,counterId:counterA};
    expect((await myCounters(handle.db,assigned)).map(c=>c.id)).toEqual([counterA]);
    const second = (await myCounters(handle.db,manager)).find(c=>c.code==="C2")!;
    expect(await openShift(handle.db,assigned,{counterId:second.id,openingCashPaise:0})).toMatchObject({ok:false,code:"location_forbidden"});
  });
  it("allows only approved credit within the shared trade balance", async () => {
    const bill = {clientKey:key(95),customerName:"TEST Shop",customerPhone:"9876543210",cart:[{sku:"KF-PALLI-100",quantity:1}],payments:[{method:"credit",amountPaise:12900}]};
    expect(await completeBill(handle.db,manager,bill,now)).toMatchObject({ok:false,code:"no_credit"});
    const account = {code:"TEST-SHOP",kind:"retailer",name:bill.customerName,phone:bill.customerPhone,creditLimitPaise:12000};
    expect(await saveTradeAccount(handle.db,owner,account,{create:true})).toMatchObject({ok:true});
    expect(await completeBill(handle.db,manager,bill,now)).toMatchObject({ok:false,code:"credit_limit"});
    await saveTradeAccount(handle.db,owner,{...account,creditLimitPaise:12900},{create:false});
    const done=await completeBill(handle.db,manager,bill,now);
    expect(done).toMatchObject({ok:true});
    if(!done.ok)return;
    const [order]=await handle.db.select().from(orders).where(eq(orders.externalOrderId,done.invoiceNumber));
    expect(await outstandingFor(handle.db,order.tradeAccountId!)).toBe(12900);
    expect(await completeBill(handle.db,manager,{...bill,clientKey:key(96)},now)).toMatchObject({ok:false,code:"credit_limit"});
  });
});
