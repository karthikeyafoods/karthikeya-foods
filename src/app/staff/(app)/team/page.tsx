import type { Metadata } from "next";
import { Employees } from "@/components/staff/Access";

export const metadata: Metadata = { title: "Employees" };

export default function StaffEmployeesPage() {
  return <Employees />;
}
