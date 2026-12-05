import type { Metadata } from "next";
import { FullLogo } from "@/components/Logo";
import { SignIn } from "@/components/staff/SignIn";

export const metadata: Metadata = { title: "Sign in" };

export default function StaffSignInPage() {
  return (
    <main id="main" className="page flex flex-1 flex-col items-center gap-8 py-12">
      <FullLogo width={220} />
      <SignIn />
    </main>
  );
}
