import { connection } from "next/server";
import Link from "next/link";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { categoryPath } from "@/lib/site";

const linkClass =
  "relative flex min-h-12 shrink-0 items-center whitespace-nowrap px-3 text-ink transition-colors hover:text-burgundy after:absolute after:inset-x-3 after:bottom-2 after:h-0.5 after:origin-left after:scale-x-0 after:bg-gold after:transition-transform hover:after:scale-x-100";

/** Only categories with something published appear (sign-off: hide empty collections). */
export async function CategoryNav({ variant = "link" }: { variant?: "link" | "chip" }) {
  await connection();
  const { categories } = await listPublicCatalogue(await getDb());
  return categories.map(({ category, slug, name }) => (
    <li key={category}>
      <Link href={categoryPath(slug)} className={variant === "chip" ? "chip" : linkClass}>
        {name}
      </Link>
    </li>
  ));
}

export { linkClass as navLinkClass };
