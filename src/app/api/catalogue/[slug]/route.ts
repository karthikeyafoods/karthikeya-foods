import { connection } from "next/server";
import { getPublicProduct } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { errorJson } from "@/lib/http";

/** One published product. Drafts answer 404 exactly like unknown slugs. */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await context.params;
  const product = await getPublicProduct(await getDb(), slug);
  if (!product) return errorJson(404, "not_found", "We could not find that product.");
  return Response.json({ product });
}
