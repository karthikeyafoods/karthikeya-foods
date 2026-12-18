import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Till", template: "%s | Till | Karthikeya Foods" },
  robots: { index: false, follow: false },
};

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh flex-col bg-ivory">{children}</div>;
}
