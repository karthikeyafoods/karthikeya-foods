import { connection } from "next/server";
import { catalogueResponse } from "@/lib/catalogue-http";
import { getDb } from "@/lib/db";
import { handleWebhook } from "@/lib/store/payments";

/** Razorpay webhook. Signed over the raw body (X-Razorpay-Signature); each event id is processed once. */
export async function POST(request: Request) {
  await connection();
  const raw = await request.text();
  const result = await handleWebhook(await getDb(), raw, request.headers.get("x-razorpay-signature"), request.headers.get("x-razorpay-event-id"));
  return catalogueResponse(result);
}
