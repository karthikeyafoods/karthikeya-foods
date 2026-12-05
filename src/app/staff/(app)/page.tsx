import type { Metadata } from "next";
import { Today } from "@/components/staff/Orders";

export const metadata: Metadata = { title: "Today" };

export default function StaffHomePage() {
  return <Today />;
}
