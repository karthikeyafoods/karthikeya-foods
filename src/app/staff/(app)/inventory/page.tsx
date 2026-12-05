import type { Metadata } from "next";
import { Inventory } from "@/components/staff/Inventory";

export const metadata: Metadata = { title: "Inventory" };

export default function StaffInventoryPage() {
  return <Inventory />;
}
