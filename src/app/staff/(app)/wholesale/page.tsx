import type { Metadata } from "next";
import { Wholesale } from "@/components/staff/Wholesale";

export const metadata: Metadata = { title: "Retailers and wholesale" };

export default function StaffWholesalePage() {
  return <Wholesale />;
}
