import type { Metadata } from "next";
import { Suspense } from "react";
import { ShopView } from "@/components/ShopView";
import { ProductGridSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Shop podis and pickles",
  description: "Andhra podis and pickles from Karthikeya Foods.",
};

export default function ShopPage({ searchParams }: PageProps<"/shop">) {
  return (
    <div className="page py-10 sm:py-14">
      <p className="eyebrow">Shop</p>
      <h1 className="mt-2 text-4xl sm:text-5xl">Andhra podis &amp; pickles</h1>
      <p className="mt-3 max-w-2xl text-lg text-ink-soft">For soft idlis, crisp dosas and that last spoonful of curd rice.</p>
      <Suspense fallback={<div className="mt-8"><ProductGridSkeleton count={8} /></div>}>
        <ShopView category={null} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
