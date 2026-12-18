import type { Metadata } from "next";
import { Suspense } from "react";
import { PrintableReceipt } from "@/components/pos/Pos";

export const metadata: Metadata = { title: "Receipt" };

/** ?invoice=&paper=58|80|a4. Opens the print dialog once loaded; A4 can be saved as PDF there. */
export default function ReceiptPage() {
  return (
    <Suspense fallback={<p className="p-4">Loading…</p>}>
      <PrintableReceipt />
    </Suspense>
  );
}
