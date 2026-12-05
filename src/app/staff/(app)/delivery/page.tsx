import type { Metadata } from "next";
import { DeliveryPins } from "@/components/staff/Settings";

export const metadata: Metadata = { title: "Delivery PINs" };

export default function StaffDeliveryPinsPage() {
  return <DeliveryPins />;
}
