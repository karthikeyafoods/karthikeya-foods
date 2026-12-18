import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapEntries } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";

/** Built from the published catalogue on each request, so it changes with every publish or rollback. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = env().siteUrl;
  const { categorySlugs, slugs } = await sitemapEntries(await getDb());
  return [
    { url: `${base}/` },
    { url: `${base}/shop` },
    ...categorySlugs.map((slug) => ({ url: `${base}/shop/${slug}` })),
    ...slugs.map((slug) => ({ url: `${base}/products/${slug}` })),
  ];
}
