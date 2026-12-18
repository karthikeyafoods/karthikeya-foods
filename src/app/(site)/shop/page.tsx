import type { Metadata } from "next";
import { Suspense } from "react";
import { ShopView } from "@/components/ShopView";

export const metadata: Metadata = {
  title: "Shop podis and pickles",
  description: "Andhra podis and pickles from Karthikeya Foods.",
};

export default function ShopPage({ searchParams }: PageProps<"/shop">) {
  return (
    <div className="page py-12">
      <h1 className="text-4xl sm:text-5xl">Andhra podis &amp; pickles</h1>
      <p className="mt-3 max-w-2xl text-lg text-ink-soft">For soft idlis, crisp dosas and that last spoonful of curd rice.</p>
      <Suspense fallback={<p className="mt-8 text-ink-soft">Loading products…</p>}>
        <ShopView category={null} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
