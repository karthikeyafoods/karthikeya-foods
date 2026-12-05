import type { Metadata } from "next";
import { BasketView } from "@/components/store/BasketView";

export const metadata: Metadata = { title: "Basket", robots: { index: false } };

export default function BasketPage() {
  return (
    <div className="page py-8 sm:py-12">
      <h1 className="text-4xl">Your basket</h1>
      <BasketView />
    </div>
  );
}
