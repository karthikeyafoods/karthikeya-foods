import type { Metadata } from "next";
import { SystemSettings } from "@/components/staff/Oversight";

export const metadata: Metadata = { title: "Settings and system" };

export default function Page() {
  return <SystemSettings />;
}
