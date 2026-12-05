import { connection } from "next/server";
import Link from "next/link";
import { listPublicCatalogue } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";
import { CATEGORY_LABEL, categoryPath } from "@/lib/site";

const linkClass = "flex min-h-12 shrink-0 items-center whitespace-nowrap px-3 text-ink hover:text-burgundy hover:underline underline-offset-4";

/** Only categories with something published appear (sign-off: hide empty collections). */
export async function CategoryNav() {
  await connection();
  const { categories } = await listPublicCatalogue(await getDb());
  return categories.map(({ category }) => (
    <li key={category}>
      <Link href={categoryPath(category)} className={linkClass}>
        {CATEGORY_LABEL[category].plural}
      </Link>
    </li>
  ));
}

export { linkClass as navLinkClass };
