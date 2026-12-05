import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderView } from "@/components/store/OrderView";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

export default function OrderPage({ params, searchParams }: PageProps<"/orders/[reference]">) {
  return (
    <div className="page py-8 sm:py-12">
      <Suspense fallback={<p className="text-ink-soft">Loading your order…</p>}>
        <Order params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Order({ params, searchParams }: Pick<PageProps<"/orders/[reference]">, "params" | "searchParams">) {
  const reference = decodeURIComponent((await params).reference).toUpperCase().slice(0, 20);
  const pay = (await searchParams).pay === "1";
  return (
    <>
      <h1 className="text-4xl">Order {reference}</h1>
      <OrderView reference={reference} startPayment={pay} />
    </>
  );
}
