import type { Metadata } from "next";
import { Catalogue } from "@/components/staff/Catalogue";

export const metadata: Metadata = { title: "Catalogue" };

export default function StaffCataloguePage() {
  return <Catalogue />;
}
