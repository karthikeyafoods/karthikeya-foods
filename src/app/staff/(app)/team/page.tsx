import type { Metadata } from "next";
import { Team } from "@/components/staff/Settings";

export const metadata: Metadata = { title: "Team" };

export default function StaffTeamPage() {
  return <Team />;
}
