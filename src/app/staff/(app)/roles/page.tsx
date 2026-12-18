import type { Metadata } from "next";
import { RolesMatrix } from "@/components/staff/Access";

export const metadata: Metadata = { title: "Roles and permissions" };

export default function StaffRolesPage() {
  return <RolesMatrix />;
}
