import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { catalogue, findVariant, type Variant } from "./catalogue";

export const HOLD_MINUTES = 15;
const HOLD_MS = HOLD_MINUTES * 60 * 1000;

/** Sample list only. Replace with the owner's serviceable PINs before launch. */
export const SAMPLE_SERVICEABLE_PINS = ["500001", "500016", "520001", "530001"] as const;

export type ReleaseState = "released" | "held" | "expired" | "unreleased";
export type Fixture = "staging-day1" | "race-pack" | "catalogue";

export type Lot = {
  id: string;
  sku: string;
  onHand: number;
  releaseState: ReleaseState;
  expiresOn: string;
  label: string;
};

type Reservation = {
  orderId: string;
  lotId: string;
  sku: string;
  quantity: number;
  status: "live" | "released";
};

export type OrderStatus = "unpaid" | "pending_payment" | "paid" | "expired";

export type Order = {
  id: string;
  reference: string;
  status: OrderStatus;
  fixture: Fixture;
  pin: string;
  challenge: string;
  currency: "INR";
  lines: Array<{ sku: string; name: string; quantity: number; lineExTaxPaise: number }>;
  discountPaise: number;
  merchandiseExTaxPaise: number;
  shippingPaise: number;
  taxPaise: number;
  grandTotalPaise: number;
  lots: Array<{ lotId: string; quantity: number }>;
  reservedUntil: number;
  shipment: null | { tracking: string; at: string };
};

type Refund = {
  operationId: string;
  orderId: string;
  merchandisePaise: number;
  taxPaise: number;
  reason: string;
  stockReversed: false;
};

type ImportRow = {
  channel: string;
  externalOrderId: string;
  sku: string;
  amountPaise: number;
  saleDate: string;
};

type State = {
  lots: Lot[];
  orders: Order[];
  reservations: Reservation[];
  idempotency: Map<string, { payload: string; orderId: string }>;
  imports: Map<string, ImportRow>;
  refunds: Map<string, Refund>;
  paymentEventIds: Set<string>;
  nextNumber: number;
};

const GLOBAL_KEY = "__karthikeyaFoodsCommerce";

function seedLots(): Lot[] {
  const planned = catalogue
    .filter((item) => item.category === "podi")
    .map<Lot>((item) => ({
      id: `${item.sku}-PLAN`,
      sku: item.sku,
      onHand: 0,
      releaseState: "unreleased",
      expiresOn: "2027-12-31",
      label: "First batch planned at 20 packs. Nothing is packed or released.",
    }));

  return [
    ...planned,
    {
      id: "PICK-HELD",
      sku: "PICK-PACK",
      onHand: 3,
      releaseState: "held",
      expiresOn: "2026-06-01",
      label: "Held staging lot. Earliest expiry, and it must not be picked.",
    },
    {
      id: "PICK-EXPIRED",
      sku: "PICK-PACK",
      onHand: 3,
      releaseState: "expired",
      expiresOn: "2020-01-01",
      label: "Expired staging lot.",
    },
    {
      id: "PICK-DRAFT",
      sku: "PICK-PACK",
      onHand: 3,
      releaseState: "unreleased",
      expiresOn: "2026-01-01",
      label: "Unreleased staging lot.",
    },
    {
      id: "PICK-EARLY",
      sku: "PICK-PACK",
      onHand: 2,
      releaseState: "released",
      expiresOn: "2027-01-01",
      label: "Released staging lot, earlier expiry.",
    },
    {
      id: "PICK-LATE",
      sku: "PICK-PACK",
      onHand: 2,
      releaseState: "released",
      expiresOn: "2027-08-01",
      label: "Released staging lot, later expiry.",
    },
    {
      id: "RACE-1",
      sku: "RACE-PACK",
      onHand: 1,
      releaseState: "released",
      expiresOn: "2027-03-01",
      label: "One released pack for the reservation race.",
    },
    {
      id: "STAGE-1",
      sku: "STAGING-PODI",
      onHand: 100,
      releaseState: "released",
      expiresOn: "2027-03-01",
      label: "Staging fixture stock. Not a catalogue pack.",
    },
  ];
}

function seed(): State {
  return {
    lots: seedLots(),
    orders: [],
    reservations: [],
    idempotency: new Map(),
    imports: new Map(),
    refunds: new Map(),
    paymentEventIds: new Set(),
    nextNumber: 1001,
  };
}

function state(): State {
  const g = globalThis as typeof globalThis & { [GLOBAL_KEY]?: State };
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = seed();
  return g[GLOBAL_KEY];
}

export function resetForTests(): void {
  (globalThis as typeof globalThis & { [GLOBAL_KEY]?: State })[GLOBAL_KEY] = seed();
}

export function pinStatus(pin: string): "invalid" | "unserviceable" | "serviceable" {
  if (!/^\d{6}$/.test(pin)) return "invalid";
  return (SAMPLE_SERVICEABLE_PINS as readonly string[]).includes(pin)
    ? "serviceable"
    : "unserviceable";
}

function todayISO(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function isEligible(lot: Lot, now: number): boolean {
  return lot.releaseState === "released" && lot.expiresOn >= todayISO(now) && lot.onHand > 0;
}

function reservedQty(lotId: string): number {
  return state()
    .reservations.filter((reservation) => reservation.lotId === lotId && reservation.status === "live")
    .reduce((sum, reservation) => sum + reservation.quantity, 0);
}

export function releaseExpiredHolds(now = Date.now()): void {
  for (const order of state().orders) {
    if (order.status !== "unpaid") continue;
    if (order.reservedUntil > now) continue;
    for (const reservation of state().reservations) {
      if (reservation.orderId === order.id && reservation.status === "live") {
        reservation.status = "released";
      }
    }
    order.status = "expired";
  }
}

export function availableUnits(sku: string, now = Date.now()): number {
  releaseExpiredHolds(now);
  return state().lots.reduce((sum, lot) => {
    if (lot.sku !== sku || !isEligible(lot, now)) return sum;
    return sum + Math.max(0, lot.onHand - reservedQty(lot.id));
  }, 0);
}

export function planPick(
  sku: string,
  quantity: number,
  now = Date.now(),
):
  | { ok: true; picks: Array<{ lotId: string; quantity: number }> }
  | { ok: false; code: "insufficient_stock" } {
  if (!Number.isInteger(quantity) || quantity < 1) {
    return { ok: false, code: "insufficient_stock" };
  }
  const lots = state()
    .lots.filter((lot) => lot.sku === sku && isEligible(lot, now))
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || a.id.localeCompare(b.id));
  let remaining = quantity;
  const picks: Array<{ lotId: string; quantity: number }> = [];
  for (const lot of lots) {
    const free = lot.onHand - reservedQty(lot.id);
    if (free <= 0) continue;
    const take = Math.min(free, remaining);
    picks.push({ lotId: lot.id, quantity: take });
    remaining -= take;
    if (remaining === 0) return { ok: true, picks };
  }
  return { ok: false, code: "insufficient_stock" };
}

export function listLots(): Array<Lot & { available: number }> {
  releaseExpiredHolds();
  return state().lots.map((lot) => ({
    ...lot,
    available: isEligible(lot, Date.now()) ? Math.max(0, lot.onHand - reservedQty(lot.id)) : 0,
  }));
}

export type Blocker = { sku: string; code: string; message: string };

export type Quote = {
  ok: true;
  fixture: Fixture;
  pin: string;
  lines: Order["lines"];
  discountPaise: number;
  merchandiseExTaxPaise: number;
  shippingPaise: number;
  taxPaise: number;
  grandTotalPaise: number;
  currency: "INR";
  quoteVersion: string;
  blockers: [];
};

export type QuoteFailure = {
  ok: false;
  status: number;
  code: string;
  message: string;
  blockers: Blocker[];
};

function versionOf(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

function lineInput(lines: unknown): Array<{ sku: string; quantity: number }> | null {
  if (!Array.isArray(lines)) return null;
  const parsed: Array<{ sku: string; quantity: number }> = [];
  for (const line of lines) {
    if (!line || typeof line !== "object") return null;
    const sku = "sku" in line ? line.sku : undefined;
    const quantity = "quantity" in line ? line.quantity : undefined;
    if (typeof sku !== "string" || !Number.isInteger(quantity) || Number(quantity) < 1) return null;
    parsed.push({ sku, quantity: Number(quantity) });
  }
  return parsed;
}

function sameLines(
  lines: Array<{ sku: string; quantity: number }>,
  expected: Array<{ sku: string; quantity: number }>,
): boolean {
  if (lines.length !== expected.length) return false;
  return expected.every((line, index) => lines[index]?.sku === line.sku && lines[index]?.quantity === line.quantity);
}

function catalogueBlockers(lines: Array<{ sku: string; quantity: number }>, now: number): Blocker[] {
  const blockers: Blocker[] = [];
  for (const line of lines) {
    const item = findVariant(line.sku);
    if (!item) {
      blockers.push({ sku: line.sku, code: "unknown_sku", message: `${line.sku} is not in the catalogue.` });
      continue;
    }
    if (item.publishState !== "published") {
      blockers.push({ sku: line.sku, code: "not_published", message: `${item.name} is still a draft.` });
      continue;
    }
    if (item.sellingPricePaise == null) {
      blockers.push({
        sku: line.sku,
        code: "selling_price_pending",
        message: `${item.name} has no approved selling price.`,
      });
      continue;
    }
    if (availableUnits(line.sku, now) < line.quantity) {
      blockers.push({
        sku: line.sku,
        code: "unreleased",
        message: `${item.name} has no released quantity for this order.`,
      });
    }
  }
  return blockers;
}

export function quoteCart(input: {
  fixture: Fixture;
  pin: string;
  lines: unknown;
  now?: number;
}): Quote | QuoteFailure {
  const now = input.now ?? Date.now();
  releaseExpiredHolds(now);
  const lines = lineInput(input.lines);
  if (!lines) {
    return { ok: false, status: 400, code: "invalid_fields", message: "Each line needs a SKU and a positive quantity.", blockers: [] };
  }
  const pin = pinStatus(input.pin);
  if (pin === "invalid") {
    return { ok: false, status: 400, code: "invalid_fields", message: "Enter a 6-digit PIN.", blockers: [] };
  }
  if (pin === "unserviceable") {
    return {
      ok: false,
      status: 422,
      code: "pin_not_serviceable",
      message: `No pack in this quote can ship to ${input.pin}.`,
      blockers: lines.map((line) => ({
        sku: line.sku,
        code: "pin_not_serviceable",
        message: `${line.sku} cannot ship to ${input.pin}.`,
      })),
    };
  }

  if (input.fixture === "staging-day1") {
    if (!sameLines(lines, [{ sku: "STAGING-PODI", quantity: 2 }])) {
      return {
        ok: false,
        status: 422,
        code: "invalid_fixture",
        message: "The day-1 fixture is exactly two staging podis.",
        blockers: [],
      };
    }
    if (availableUnits("STAGING-PODI", now) < 2) {
      return { ok: false, status: 409, code: "insufficient_stock", message: "Staging podi stock is short.", blockers: [] };
    }
    const body = {
      fixture: input.fixture,
      lines: [{ sku: "STAGING-PODI", name: "Staging test podi", quantity: 2, lineExTaxPaise: 20_000 }],
      discountPaise: 2_000,
      merchandiseExTaxPaise: 18_000,
      shippingPaise: 1_000,
      taxPaise: 900,
      grandTotalPaise: 19_900,
    };
    return { ok: true, pin: input.pin, currency: "INR", blockers: [], quoteVersion: versionOf(body), ...body };
  }

  if (input.fixture === "race-pack") {
    if (!sameLines(lines, [{ sku: "RACE-PACK", quantity: 1 }])) {
      return { ok: false, status: 422, code: "invalid_fixture", message: "The race fixture is one pack.", blockers: [] };
    }
    if (availableUnits("RACE-PACK", now) < 1) {
      return {
        ok: false,
        status: 409,
        code: "insufficient_stock",
        message: "The last staging pack is already reserved.",
        blockers: [{ sku: "RACE-PACK", code: "insufficient_stock", message: "No released unit is free." }],
      };
    }
    const body = {
      fixture: input.fixture,
      lines: [{ sku: "RACE-PACK", name: "Race pack", quantity: 1, lineExTaxPaise: 10_000 }],
      discountPaise: 0,
      merchandiseExTaxPaise: 10_000,
      shippingPaise: 0,
      taxPaise: 0,
      grandTotalPaise: 10_000,
    };
    return { ok: true, pin: input.pin, currency: "INR", blockers: [], quoteVersion: versionOf(body), ...body };
  }

  const blockers = catalogueBlockers(lines, now);
  if (blockers.length > 0) {
    return {
      ok: false,
      status: 422,
      code: "not_purchasable",
      message: "One or more packs cannot be sold.",
      blockers,
    };
  }

  const priced = lines.map((line) => {
    const item = findVariant(line.sku) as Variant;
    const lineExTaxPaise = (item.sellingPricePaise as number) * line.quantity;
    return { sku: item.sku, name: item.name, quantity: line.quantity, lineExTaxPaise };
  });
  const merchandiseExTaxPaise = priced.reduce((sum, line) => sum + line.lineExTaxPaise, 0);
  const body = {
    fixture: input.fixture,
    lines: priced,
    discountPaise: 0,
    merchandiseExTaxPaise,
    shippingPaise: 0,
    taxPaise: 0,
    grandTotalPaise: merchandiseExTaxPaise,
  };
  return { ok: true, pin: input.pin, currency: "INR", blockers: [], quoteVersion: versionOf(body), ...body };
}

function publicOrder(order: Order) {
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    currency: order.currency,
    lines: order.lines,
    discountPaise: order.discountPaise,
    merchandiseExTaxPaise: order.merchandiseExTaxPaise,
    shippingPaise: order.shippingPaise,
    taxPaise: order.taxPaise,
    grandTotalPaise: order.grandTotalPaise,
    lots: order.lots,
    reservedUntil: new Date(order.reservedUntil).toISOString(),
    shipment: order.shipment,
  };
}

export function placeOrder(input: {
  idempotencyKey: string;
  fixture: Fixture;
  pin: string;
  challenge: string;
  lines: unknown;
  quoteVersion: string;
  now?: number;
}):
  | { ok: true; status: number; replayed: boolean; order: ReturnType<typeof publicOrder> }
  | QuoteFailure
  | { ok: false; status: number; code: string; message: string; blockers: Blocker[]; quote?: Quote } {
  const now = input.now ?? Date.now();
  if (!input.idempotencyKey || input.idempotencyKey.length < 8) {
    return { ok: false, status: 400, code: "invalid_fields", message: "An idempotency key is required.", blockers: [] };
  }
  if (!/^\d{4}$/.test(input.challenge)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_fields",
      message: "The contact challenge must be exactly 4 digits.",
      blockers: [],
    };
  }
  const payload = JSON.stringify({
    fixture: input.fixture,
    pin: input.pin,
    challenge: input.challenge,
    lines: input.lines,
    quoteVersion: input.quoteVersion,
  });
  const existing = state().idempotency.get(input.idempotencyKey);
  if (existing) {
    if (existing.payload !== payload) {
      return {
        ok: false,
        status: 409,
        code: "idempotency_conflict",
        message: "This idempotency key was already used for a different order.",
        blockers: [],
      };
    }
    const order = state().orders.find((item) => item.id === existing.orderId);
    if (!order) {
      return { ok: false, status: 409, code: "idempotency_conflict", message: "The original order is missing.", blockers: [] };
    }
    return { ok: true, status: 200, replayed: true, order: publicOrder(order) };
  }
  const quote = quoteCart({ fixture: input.fixture, pin: input.pin, lines: input.lines, now });
  if (!quote.ok) return quote;
  if (quote.quoteVersion !== input.quoteVersion) {
    return {
      ok: false,
      status: 409,
      code: "stale_quote",
      message: "The total changed. Review the updated quote before placing the order.",
      blockers: [],
      quote,
    };
  }
  const quantityBySku = new Map<string, number>();
  for (const line of quote.lines) {
    quantityBySku.set(line.sku, (quantityBySku.get(line.sku) ?? 0) + line.quantity);
  }
  const allocation: Array<{ lotId: string; quantity: number; sku: string }> = [];
  for (const [sku, quantity] of quantityBySku) {
    const planned = planPick(sku, quantity, now);
    if (!planned.ok) {
      return {
        ok: false,
        status: 409,
        code: "insufficient_stock",
        message: "Released stock was taken before this order could reserve it.",
        blockers: [],
      };
    }
    for (const pick of planned.picks) allocation.push({ ...pick, sku });
  }

  const current = state();
  const number = current.nextNumber++;
  const order: Order = {
    id: `ord_${number}`,
    reference: `KF-${number}`,
    status: "unpaid",
    fixture: input.fixture,
    pin: input.pin,
    challenge: input.challenge,
    currency: "INR",
    lines: quote.lines,
    discountPaise: quote.discountPaise,
    merchandiseExTaxPaise: quote.merchandiseExTaxPaise,
    shippingPaise: quote.shippingPaise,
    taxPaise: quote.taxPaise,
    grandTotalPaise: quote.grandTotalPaise,
    lots: allocation.map(({ lotId, quantity }) => ({ lotId, quantity })),
    reservedUntil: now + HOLD_MS,
    shipment: null,
  };
  current.orders.push(order);
  for (const reserved of allocation) {
    current.reservations.push({
      orderId: order.id,
      lotId: reserved.lotId,
      sku: reserved.sku,
      quantity: reserved.quantity,
      status: "live",
    });
  }
  current.idempotency.set(input.idempotencyKey, { payload, orderId: order.id });
  return { ok: true, status: 201, replayed: false, order: publicOrder(order) };
}

export function markAwaitingPayment(orderId: string): { ok: boolean } {
  const order = state().orders.find((item) => item.id === orderId);
  if (!order || order.status !== "unpaid") return { ok: false };
  order.status = "pending_payment";
  return { ok: true };
}

export function forceHoldExpiryForTests(orderId: string): void {
  const order = state().orders.find((item) => item.id === orderId);
  if (order) order.reservedUntil = 0;
}

function signPayment(secret: string, orderId: string, amountPaise: number, currency: string, eventId: string): string {
  return createHmac("sha256", secret).update(`${orderId}|${amountPaise}|${currency}|${eventId}`).digest("hex");
}

export function paymentSignature(
  secret: string,
  orderId: string,
  amountPaise: number,
  currency: string,
  eventId: string,
): string {
  return signPayment(secret, orderId, amountPaise, currency, eventId);
}

export function verifyPayment(input: {
  orderId: string;
  amountPaise: number;
  currency: string;
  eventId: string;
  signature: string;
}):
  | { ok: true; status: number; replayed: boolean; order: ReturnType<typeof publicOrder> }
  | { ok: false; status: number; code: string; message: string } {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) {
    return { ok: false, status: 503, code: "webhook_not_configured", message: "Payment verification is not configured." };
  }
  const order = state().orders.find((item) => item.id === input.orderId);
  if (!order) return { ok: false, status: 404, code: "unknown_order", message: "Order not found." };
  const expected = signPayment(secret, input.orderId, input.amountPaise, input.currency, input.eventId);
  const left = Buffer.from(expected);
  const right = Buffer.from(input.signature);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { ok: false, status: 401, code: "signature_invalid", message: "Payment signature was rejected." };
  }
  if (input.currency !== "INR" || !Number.isInteger(input.amountPaise)) {
    return { ok: false, status: 422, code: "invalid_fields", message: "Currency must be INR and the amount must be integer paise." };
  }
  if (input.amountPaise !== order.grandTotalPaise) {
    return { ok: false, status: 422, code: "amount_mismatch", message: "The payment amount does not match the order." };
  }
  if (state().paymentEventIds.has(input.eventId)) {
    return { ok: true, status: 200, replayed: true, order: publicOrder(order) };
  }
  if (order.status !== "unpaid" && order.status !== "pending_payment") {
    return { ok: false, status: 409, code: "not_payable", message: `This order is ${order.status}.` };
  }
  state().paymentEventIds.add(input.eventId);
  order.status = "paid";
  return { ok: true, status: 200, replayed: false, order: publicOrder(order) };
}

export function listOrdersForStaff(role: "owner" | "finance" | "fulfilment" | "marketing") {
  if (role === "marketing") {
    return { ok: false as const, status: 403, code: "forbidden", message: "Marketing can see aggregate results, not customer orders." };
  }
  return {
    ok: true as const,
    orders: state().orders.map((order) => ({
      ...publicOrder(order),
      challenge: order.challenge,
      pin: order.pin,
    })),
  };
}

export function trackOrder(reference: string, challenge: string) {
  const order = state().orders.find((item) => item.reference === reference);
  if (!order || order.challenge !== challenge) {
    return { ok: false as const, status: 401, code: "verification_failed", message: "That order number and contact check do not match." };
  }
  return {
    ok: true as const,
    reference: order.reference,
    status: order.status,
    shipment: order.shipment,
    grandTotalPaise: order.grandTotalPaise,
  };
}

export function postRefund(input: {
  role: "owner" | "finance" | "fulfilment" | "marketing";
  orderId: string;
  operationId: string;
  merchandisePaise: number;
  taxPaise: number;
  reason: string;
}) {
  if (input.role !== "owner") {
    return { ok: false as const, status: 403, code: "owner_required", message: "Only the owner can authorise a refund." };
  }
  if (!input.operationId || !input.reason) {
    return { ok: false as const, status: 400, code: "invalid_fields", message: "A stable operation id and a reason are required." };
  }
  const existing = state().refunds.get(input.operationId);
  if (existing) {
    const same =
      existing.orderId === input.orderId &&
      existing.merchandisePaise === input.merchandisePaise &&
      existing.taxPaise === input.taxPaise;
    if (!same) {
      return { ok: false as const, status: 409, code: "idempotency_conflict", message: "This operation id was used for a different refund." };
    }
    return { ok: true as const, status: 200, replayed: true, refund: existing };
  }
  const order = state().orders.find((item) => item.id === input.orderId);
  if (!order || order.status !== "paid") {
    return { ok: false as const, status: 409, code: "not_refundable", message: "Refunds start from a paid order." };
  }
  if (!Number.isInteger(input.merchandisePaise) || !Number.isInteger(input.taxPaise) || input.merchandisePaise < 0 || input.taxPaise < 0) {
    return { ok: false as const, status: 400, code: "invalid_fields", message: "Refund amounts must be non-negative integer paise." };
  }
  const prior = [...state().refunds.values()].filter((refund) => refund.orderId === order.id);
  const usedMerchandise = prior.reduce((sum, refund) => sum + refund.merchandisePaise, 0);
  const usedTax = prior.reduce((sum, refund) => sum + refund.taxPaise, 0);
  if (usedMerchandise + input.merchandisePaise > order.merchandiseExTaxPaise || usedTax + input.taxPaise > order.taxPaise) {
    return { ok: false as const, status: 422, code: "exceeds_balance", message: "The refund is larger than the remaining balance." };
  }
  const refund: Refund = {
    operationId: input.operationId,
    orderId: order.id,
    merchandisePaise: input.merchandisePaise,
    taxPaise: input.taxPaise,
    reason: input.reason,
    stockReversed: false,
  };
  state().refunds.set(input.operationId, refund);
  return { ok: true as const, status: 201, replayed: false, refund };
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

export function refundCount(): number {
  return state().refunds.size;
}
