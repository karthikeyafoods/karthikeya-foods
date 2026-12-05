import type { Metadata } from "next";
import { LotDetail } from "@/components/staff/Inventory";

export const metadata: Metadata = { title: "Lot" };

export default function StaffLotPage() {
  return <LotDetail />;
}
