import type { Metadata } from "next";
import { OrderDetail } from "@/components/staff/Orders";

export const metadata: Metadata = { title: "Order" };

export default function StaffOrderPage() {
  return <OrderDetail />;
}
