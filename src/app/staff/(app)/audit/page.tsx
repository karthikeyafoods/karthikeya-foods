import type { Metadata } from "next";
import { AuditLog } from "@/components/staff/Oversight";

export const metadata: Metadata = { title: "Audit log" };

export default function Page() {
  return <AuditLog />;
}
