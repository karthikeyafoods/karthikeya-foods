import type { Metadata } from "next";
import { Website } from "@/components/staff/Website";

export const metadata: Metadata = { title: "Website" };

export default function Page() {
  return <Website />;
}
