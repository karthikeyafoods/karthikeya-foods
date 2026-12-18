/**
 * Phases 11 and 12: owner-managed website content and the searchable audit
 * log, customers and notifications views. All values are TEST DATA.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createStaff, staffIdentity, type StaffIdentity } from "@/lib/auth/staff";
import { customers, staffUsers } from "@/lib/db/schema";
import { listCustomers, maskDestination, searchAudit } from "@/lib/store/oversight";
import { publicContent, readContent, saveContent } from "@/lib/store/website";
import { freshDb } from "./helpers";
import { readyStore } from "./store-fixture";

let handle: Awaited<ReturnType<typeof freshDb>>;
let owner: StaffIdentity;
let marketer: StaffIdentity;

beforeAll(async () => {
  handle = await freshDb();
  const { owner: created } = await readyStore(handle.db);
  const [row] = await handle.db.select().from(staffUsers).where(eq(staffUsers.id, created.id));
  owner = await staffIdentity(handle.db, row);
  marketer = await createStaff(handle.db, { email: "marketing@kf.test", name: "TEST Marketer", role: "marketing", password: "a-long-test-password" }, owner);
});
afterAll(() => handle.close());

const banner = (extra: Record<string, unknown> = {}) => ({ title: "TEST banner", href: "/shop", active: true, ...extra });

describe("website content", () => {
  it("starts empty and shows nothing made up", async () => {
    expect(await publicContent(handle.db)).toEqual({ announcement: null, banners: [], storyText: null });
  });

  it("refuses unsafe links, pictures without a description and too many banners", async () => {
    const refuse = async (input: unknown) => expect(await saveContent(handle.db, marketer, input)).toMatchObject({ ok: false, code: "invalid_fields" });
    await refuse({ banners: [banner({ href: "javascript:alert(1)" })] });
    await refuse({ banners: [banner({ href: "//evil.example/x" })] });
    await refuse({ banners: [banner({ href: "http://plain.example/" })] });
    await refuse({ banners: [banner({ imageUrl: "/images/test.jpg" })] });
    await refuse({ banners: [banner({ imageUrl: "data:image/png;base64,AAAA", imageAlt: "x" })] });
    await refuse({ banners: [banner({ title: "  " })] });
    await refuse({ banners: [banner({ startsOn: "2026-12-10", endsOn: "2026-12-01" })] });
    await refuse({ banners: Array.from({ length: 7 }, () => banner()) });
    await refuse({ announcement: { active: true, text: "" } });
    expect(await readContent(handle.db)).toMatchObject({ banners: [] });
  });

  it("saves, audits and shows only active banners in their dates", async () => {
    const saved = await saveContent(handle.db, marketer, {
      announcement: { text: "TEST announcement", textTe: "పరీక్ష", href: "/shop", active: true },
      banners: [
        banner({ title: "TEST now", imageUrl: "/images/test.jpg", imageAlt: "TEST picture" }),
        banner({ title: "TEST later", startsOn: "2027-01-01" }),
        banner({ title: "TEST hidden", active: false }),
        banner({ title: "TEST external", href: "https://example.test/page", ctaLabel: "" }),
      ],
      storyText: "TEST story",
    });
    expect(saved).toMatchObject({ ok: true });
    const shown = await publicContent(handle.db, new Date("2026-12-18T06:00:00Z"));
    expect(shown.announcement).toMatchObject({ text: "TEST announcement", textTe: "పరీక్ష" });
    expect(shown.banners.map((row) => row.title)).toEqual(["TEST now", "TEST external"]);
    expect(shown.banners[1]).toMatchObject({ href: "https://example.test/page", ctaLabel: "Shop now" });
    expect(shown.storyText).toBe("TEST story");
    expect((await publicContent(handle.db, new Date("2027-01-02T06:00:00Z"))).banners.map((row) => row.title)).toEqual(["TEST now", "TEST later", "TEST external"]);

    const log = await searchAudit(handle.db, { action: "website." });
    expect(log.total).toBe(1);
    expect(log.events[0]).toMatchObject({ action: "website.content_changed", actorName: "TEST Marketer", actorRoleKey: "marketing" });
  });
});

describe("audit log search", () => {
  it("filters by text, action, person and date, newest first, 50 a page", async () => {
    const all = await searchAudit(handle.db, {});
    expect(all.total).toBeGreaterThan(1);
    expect(new Date(all.events[0].at).getTime()).toBeGreaterThanOrEqual(new Date(all.events.at(-1)!.at).getTime());
    expect((await searchAudit(handle.db, { actor: "marketing@kf" })).events.every((event) => event.actorName === "TEST Marketer")).toBe(true);
    expect((await searchAudit(handle.db, { actor: "nobody-at-all" })).total).toBe(0);
    expect((await searchAudit(handle.db, { q: "content_changed" })).total).toBe(1);
    // A % in the search is a literal, not a wildcard.
    expect((await searchAudit(handle.db, { q: "%" })).total).toBe(0);
    expect((await searchAudit(handle.db, { from: "2000-01-01", to: "2000-01-02" })).total).toBe(0);
    expect((await searchAudit(handle.db, { location: "NOWHERE" })).total).toBe(0);
    expect((await searchAudit(handle.db, { page: 99 })).page).toBe(Math.max(1, Math.ceil(all.total / 50)));
  });
});

describe("customers and notifications", () => {
  it("lists customers with search and masks message addresses", async () => {
    await handle.db.insert(customers).values([
      { email: "test-asha@example.test", name: "TEST Asha", phone: "+919000000001" },
      { email: "test-ravi@example.test", name: "TEST Ravi" },
    ]);
    expect((await listCustomers(handle.db, { q: "asha" })).customers.map((row) => row.name)).toEqual(["TEST Asha"]);
    expect((await listCustomers(handle.db, { q: "9000000001" })).total).toBe(1);
    expect((await listCustomers(handle.db, {})).customers[0]).toMatchObject({ paidOrders: 0, spentPaise: 0 });
    expect(maskDestination("test-asha@example.test")).toBe("te•••@example.test");
    expect(maskDestination("+919000000001")).toBe("•••0001");
  });
});
