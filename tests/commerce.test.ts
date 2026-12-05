/** Channel order import, still in memory until Phase 4. Website orders are covered in store.test.ts. */
import { beforeEach, describe, expect, it } from "vitest";
import { importChannelOrders, importCount, resetForTests } from "@/lib/commerce";

beforeEach(() => resetForTests());

describe("imports", () => {
  it("previews imports, then rejects a duplicate offline order", () => {
    const rows = [{ channel: "retail", externalOrderId: "SHOP-1", sku: "KF-PALLI-100", amountPaise: 10_000, saleDate: "2026-12-05" }];
    expect(importChannelOrders(rows, true)).toMatchObject({ committed: 0 });
    expect(importChannelOrders(rows, false)).toMatchObject({ committed: 1 });
    const again = importChannelOrders(rows, false);
    expect(again).toMatchObject({ committed: 0 });
    if (again.ok) expect(again.results[0]).toMatchObject({ ok: false, reason: "Duplicate channel order." });
  });

  it("rejects rows without the required fields", () => {
    const result = importChannelOrders([{ channel: "retail", sku: "KF-PALLI-100" }], false);
    expect(result).toMatchObject({ committed: 0 });
    expect(importCount()).toBe(0);
  });
});
