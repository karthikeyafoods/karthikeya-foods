import type { Metadata } from "next";
import { Production } from "@/components/staff/Production";

export const metadata: Metadata = { title: "Production" };

export default function StaffProductionPage() {
  return <Production />;
}
