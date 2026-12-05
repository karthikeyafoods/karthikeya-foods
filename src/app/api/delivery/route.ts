import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { checkPin } from "@/lib/store/delivery";

/** GET /api/delivery?pin=500001 */
export async function GET(request: Request) {
  await connection();
  const result = await checkPin(await getDb(), new URL(request.url).searchParams.get("pin"));
  return Response.json(result, { status: result.status === "invalid" ? 400 : 200 });
}
