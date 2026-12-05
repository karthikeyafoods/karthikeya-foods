import type { Metadata } from "next";
import { Imports } from "@/components/staff/Imports";

export const metadata: Metadata = { title: "Imports" };

export default function StaffImportsPage() {
  return <Imports />;
}
