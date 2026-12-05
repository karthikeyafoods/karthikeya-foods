import type { Metadata } from "next";
import { Offers } from "@/components/staff/Settings";

export const metadata: Metadata = { title: "Offers" };

export default function StaffOffersPage() {
  return <Offers />;
}
