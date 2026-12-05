import { listPublicVariants } from "@/lib/catalogue";

export function GET() {
  return Response.json({ products: listPublicVariants() });
}
