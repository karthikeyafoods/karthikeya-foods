import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Staff", template: "%s | Staff | Karthikeya Foods" },
  robots: { index: false, follow: false },
};

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh flex-col bg-ivory">{children}</div>;
}
