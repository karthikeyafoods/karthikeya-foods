import type { Metadata } from "next";
import { AccountView } from "@/components/store/AccountView";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default function AccountPage() {
  return (
    <div className="page py-8 sm:py-12">
      <h1 className="text-4xl">Your account</h1>
      <AccountView />
    </div>
  );
}
