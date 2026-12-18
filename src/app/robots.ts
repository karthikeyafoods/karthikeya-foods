import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { env } from "@/lib/env";

/** Only production is indexed; development and staging ask crawlers to stay away. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  const { appEnv, siteUrl } = env();
  if (appEnv !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/staff", "/pos", "/account", "/orders/", "/checkout", "/basket"] },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
