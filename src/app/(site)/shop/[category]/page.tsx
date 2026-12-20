import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { ShopView } from "@/components/ShopView";
import { ProductGridSkeleton } from "@/components/Skeletons";
import { getPublicCategory } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";

export async function generateMetadata({ params }: PageProps<"/shop/[category]">): Promise<Metadata> {
  await connection();
  const category = await getPublicCategory(await getDb(), (await params).category);
  if (!category) return { title: "Category not found" };
  const description = category.description ?? `${category.name} from Karthikeya Foods.`;
  return { title: category.name, description, alternates: { canonical: `/shop/${category.slug}` }, openGraph: { title: `${category.name} | Karthikeya Foods`, description } };
}

/** A category page. Categories (and their URL slugs) are managed in the staff app. */
export default function CategoryPage({ params, searchParams }: PageProps<"/shop/[category]">) {
  return (
    <div className="page py-10 sm:py-14">
      <Suspense fallback={<><div className="skeleton h-12 w-64" /><div className="mt-8"><ProductGridSkeleton count={8} /></div></>}>
        <Category params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Category({ params, searchParams }: Pick<PageProps<"/shop/[category]">, "params" | "searchParams">) {
  await connection();
  const category = await getPublicCategory(await getDb(), (await params).category);
  if (!category) notFound();
  return (
    <>
      <nav aria-label="Breadcrumb" className="text-sm text-ink-soft">
        <Link href="/shop" className="inline-flex min-h-11 items-center hover:text-burgundy hover:underline">
          Shop
        </Link>
        <span aria-hidden="true" className="mx-2 text-gold">/</span>
        <span aria-current="page" className="text-ink">{category.name}</span>
      </nav>
      <h1 className="mt-1 text-4xl sm:text-5xl">
        {category.name}
        {category.nameTe && (
          <span lang="te" className="ml-3 text-2xl text-ink-soft">
            {category.nameTe}
          </span>
        )}
      </h1>
      {category.description && <p className="mt-3 max-w-2xl text-lg text-ink-soft">{category.description}</p>}
      <ShopView category={category.slug} searchParams={searchParams} />
    </>
  );
}
