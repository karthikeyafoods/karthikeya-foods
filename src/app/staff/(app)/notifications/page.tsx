import type { Metadata } from "next";
import { Notifications } from "@/components/staff/Oversight";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return <Notifications />;
}
