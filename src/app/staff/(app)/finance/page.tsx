import type { Metadata } from "next";
import { Finance } from "@/components/staff/Finance";

export const metadata: Metadata = { title: "Finance" };

export default function StaffFinancePage() {
  return <Finance />;
}
