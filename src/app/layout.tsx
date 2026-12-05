import type { Metadata, Viewport } from "next";
import { DM_Serif_Text, Inter, Noto_Sans_Telugu } from "next/font/google";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

const dmSerif = DM_Serif_Text({ variable: "--font-dm-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const notoTelugu = Noto_Sans_Telugu({ variable: "--font-noto-telugu", subsets: ["telugu"], weight: ["400", "600"] });

export const metadata: Metadata = {
  title: { default: "Karthikeya Foods | Andhra podis and pickles", template: "%s | Karthikeya Foods" },
  description: "Andhra podis and pickles in small batches. Put the rice on. We'll bring the flavour.",
  icons: { icon: "/brand/emblem.svg" },
};

export const viewport: Viewport = {
  themeColor: "#70272B",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${dmSerif.variable} ${inter.variable} ${notoTelugu.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-burgundy focus:px-5 focus:py-3 focus:text-ivory"
        >
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
