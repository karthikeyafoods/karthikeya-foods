import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ShopView } from "@/components/ShopView";
import { CATEGORY_LABEL, CATEGORY_ROUTES, categoryFromRoute } from "@/lib/site";

export function generateStaticParams() {
  return Object.keys(CATEGORY_ROUTES).map((category) => ({ category }));
}

export async function generateMetadata({ params }: PageProps<"/shop/[category]">): Promise<Metadata> {
  const category = categoryFromRoute((await params).category);
  if (!category) return {};
  return { title: CATEGORY_LABEL[category].plural, description: CATEGORY_LABEL[category].blurb };
}

export default async function CategoryPage({ params, searchParams }: PageProps<"/shop/[category]">) {
  const category = categoryFromRoute((await params).category);
  if (!category) notFound();
  return (
    <div className="page py-12">
      <h1 className="text-4xl sm:text-5xl">{CATEGORY_LABEL[category].plural}</h1>
      <p className="mt-3 max-w-2xl text-lg text-ink-soft">{CATEGORY_LABEL[category].blurb}</p>
      <Suspense fallback={<p className="mt-8 text-ink-soft">Loading products…</p>}>
        <ShopView category={category} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
