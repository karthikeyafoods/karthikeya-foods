import { Suspense } from "react";
import { StaffShell } from "@/components/staff/StaffShell";

/** Every staff screen is per-person and loads after the session check, so nothing here is prerendered with data. */
export default function StaffAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="page py-16 text-ink-soft">Loading…</p>}>
      <StaffShell>{children}</StaffShell>
    </Suspense>
  );
}
