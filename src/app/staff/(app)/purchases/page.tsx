import type { Metadata } from "next";
import { Purchasing } from "@/components/staff/Purchasing";

export const metadata: Metadata = { title: "Purchases and suppliers" };

export default function StaffPurchasingPage() {
  return <Purchasing />;
}
