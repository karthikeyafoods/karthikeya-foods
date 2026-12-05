import { connection } from "next/server";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";

/**
 * The shop listing. Query: category (podi|pickle), q (search, incl. aliases
 * such as karam, pachadi, uragaya), sort (featured|price-asc|price-desc|name).
 * The filters come back as applied so the page can keep them in its URL.
 */
export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const result = await listPublicCatalogue(await getDb(), {
    category: params.get("category"),
    q: params.get("q"),
    sort: params.get("sort"),
  });
  return Response.json(result);
}
