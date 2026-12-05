import type { Metadata } from "next";
import { Reports } from "@/components/staff/Reports";

export const metadata: Metadata = { title: "Reports" };

export default function StaffReportsPage() {
  return <Reports />;
}
