import type { Metadata } from "next";
import { Locations } from "@/components/staff/Access";

export const metadata: Metadata = { title: "Stores and locations" };

export default function StaffLocationsPage() {
  return <Locations />;
}
