import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapEntries } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";

const CATEGORY_PATH = { podi: "/shop/podis", pickle: "/shop/pickles" } as const;

/** Built from the published catalogue on each request, so it changes with every publish or rollback. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = env().siteUrl;
  const { categories, slugs } = await sitemapEntries(await getDb());
  return [
    { url: `${base}/` },
    ...categories.map((category) => ({ url: `${base}${CATEGORY_PATH[category]}` })),
    ...slugs.map((slug) => ({ url: `${base}/products/${slug}` })),
  ];
}
