import type { Metadata } from "next";
import { Suspense } from "react";
import { TrackView } from "@/components/store/TrackView";

export const metadata: Metadata = { title: "Track your order", description: "Check the status of your Karthikeya Foods order." };

export default function TrackPage({ searchParams }: PageProps<"/track">) {
  return (
    <div className="page py-8 sm:py-12">
      <h1 className="text-4xl">Track your order</h1>
      <p className="mt-3 max-w-prose text-ink-soft">Enter your order number and the email or mobile number you used at checkout. We will send a code to that email or mobile.</p>
      <Suspense fallback={null}>
        <Track searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Track({ searchParams }: Pick<PageProps<"/track">, "searchParams">) {
  const value = (await searchParams).reference;
  return <TrackView initialReference={(Array.isArray(value) ? value[0] : value)?.slice(0, 20) ?? ""} />;
}
