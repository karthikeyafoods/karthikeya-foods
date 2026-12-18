import { describe, expect, it } from "vitest";
import { CONTENT_PAGES, isOwnerPlaceholder } from "@/content/pages";
import { getPublicCategory } from "@/lib/catalogue-store";
import { categoryPath, formatWeight, imageUrl, packLines, priceDisplay, shopHref, shopQuery } from "@/lib/site";
import { freshDb } from "./helpers";

describe("shop URLs", () => {
  it("maps /shop/podis and /shop/pickles to categories and back", async () => {
    // Categories now live in the database (migration 0007 keeps the old URLs).
    const handle = await freshDb();
    try {
      expect((await getPublicCategory(handle.db, "podis"))?.code).toBe("podi");
      expect((await getPublicCategory(handle.db, "pickles"))?.code).toBe("pickle");
      expect(await getPublicCategory(handle.db, "toString")).toBeNull();
      expect(await getPublicCategory(handle.db, "constructor")).toBeNull();
    } finally {
      await handle.close();
    }
    expect(categoryPath("pickles")).toBe("/shop/pickles");
  });

  it("shows stored images only from safe addresses", () => {
    expect(imageUrl("https://cdn.example.test/a.jpg")).toBe("https://cdn.example.test/a.jpg");
    expect(imageUrl("/images/a.jpg")).toBe("/images/a.jpg");
    expect(imageUrl(null)).toBeNull();
  });

  it("keeps only known filters, so shared links stay clean", () => {
    expect(shopQuery({ q: "  karam ", sort: "price-asc" })).toEqual({ q: "karam", sort: "price-asc" });
    expect(shopQuery({ q: ["a", "b"], sort: "drop-table" })).toEqual({ q: "a", sort: "featured" });
    expect(shopHref("/shop/podis", { q: "karam", sort: "featured" })).toBe("/shop/podis?q=karam");
    expect(shopHref("/shop", { q: "", sort: "name" })).toBe("/shop?sort=name");
  });
});

describe("price display", () => {
  it("shows the MRP beside a lower selling price", () => {
    expect(priceDisplay({ mrpPaise: 13_900, sellingPricePaise: 12_900 })).toEqual({
      price: "₹129.00",
      mrp: "₹139.00",
      saving: "₹10.00",
    });
  });

  it("does not repeat the MRP when it equals the price, and hides pending prices", () => {
    expect(priceDisplay({ mrpPaise: 13_900, sellingPricePaise: 13_900 }).mrp).toBeNull();
    expect(priceDisplay({ mrpPaise: 13_900, sellingPricePaise: null }).price).toBeNull();
  });

  it("formats weights", () => {
    expect(formatWeight(100)).toBe("100 g");
    expect(formatWeight(1000)).toBe("1 kg");
    expect(formatWeight(null)).toBeNull();
  });
});

describe("bilingual pack text", () => {
  it("keeps text verbatim and only accepts real language tags", () => {
    expect(
      packLines([
        { lang: "te", text: "పల్లీ కారం పొడి" },
        { lang: "en\" onclick=\"x", text: "Palli Karam Podi" },
        "Contains peanuts",
        { text: "" },
        42,
      ]),
    ).toEqual([
      { lang: "te", text: "పల్లీ కారం పొడి" },
      { lang: null, text: "Palli Karam Podi" },
      { lang: null, text: "Contains peanuts" },
    ]);
    expect(packLines(null)).toEqual([]);
  });
});

describe("site copy", () => {
  it("keeps every page unapproved until the owner signs it off", () => {
    expect(Object.values(CONTENT_PAGES).every((page) => page.approved === false)).toBe(true);
  });

  it("marks missing owner facts as placeholders, never as finished text", () => {
    const paragraphs = Object.values(CONTENT_PAGES).flatMap((page) => page.sections.flatMap((section) => section.paragraphs ?? []));
    for (const text of paragraphs) {
      if (text.includes("[OWNER]")) expect(isOwnerPlaceholder(text)).toBe(true);
    }
    const contact = CONTENT_PAGES.contact.sections.flatMap((section) => section.paragraphs ?? []).join(" ");
    expect(contact).not.toMatch(/\d{5,}|@/);
  });
});
