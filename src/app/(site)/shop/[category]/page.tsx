import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ShopView } from "@/components/ShopView";
import { getPublicCategory } from "@/lib/catalogue-store";
import { getDb } from "@/lib/db";

export async function generateMetadata({ params }: PageProps<"/shop/[category]">): Promise<Metadata> {
  await connection();
  const category = await getPublicCategory(await getDb(), (await params).category);
  if (!category) return { title: "Category not found" };
  return { title: category.name, description: category.description ?? `${category.name} from Karthikeya Foods.` };
}

/** A category page. Categories (and their URL slugs) are managed in the staff app. */
export default function CategoryPage({ params, searchParams }: PageProps<"/shop/[category]">) {
  return (
    <div className="page py-12">
      <Suspense fallback={<p className="text-ink-soft">Loading products…</p>}>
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
      <h1 className="text-4xl sm:text-5xl">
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
