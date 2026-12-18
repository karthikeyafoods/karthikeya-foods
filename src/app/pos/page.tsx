import { Suspense } from "react";
import { PosApp } from "@/components/pos/Pos";

/** The store till. Per-person; nothing is prerendered with data. */
export default function PosPage() {
  return (
    <Suspense fallback={<p className="page py-16 text-ink-soft">Loading…</p>}>
      <PosApp />
    </Suspense>
  );
}
