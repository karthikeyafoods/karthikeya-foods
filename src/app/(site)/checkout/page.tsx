import type { Metadata } from "next";
import { CheckoutView } from "@/components/store/CheckoutView";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default function CheckoutPage() {
  return (
    <div className="page py-8 sm:py-12">
      <h1 className="text-4xl">Checkout</h1>
      <CheckoutView />
    </div>
  );
}
