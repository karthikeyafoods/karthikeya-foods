import type { Metadata } from "next";
import { OrderSearch } from "@/components/staff/Orders";

export const metadata: Metadata = { title: "Orders" };

export default function StaffOrdersPage() {
  return <OrderSearch />;
}
