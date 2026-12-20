import type { Metadata, Viewport } from "next";
import { DM_Serif_Text, Inter, Noto_Sans_Telugu } from "next/font/google";
import "./globals.css";

const dmSerif = DM_Serif_Text({ variable: "--font-dm-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const notoTelugu = Noto_Sans_Telugu({ variable: "--font-noto-telugu", subsets: ["telugu"], weight: ["400", "600"], display: "swap" });

const DESCRIPTION = "Andhra podis and pickles in small batches. A spoonful of Andhra. ప్రతి ముద్దలో మన ఇంటి రుచి";

/**
 * Social previews need absolute URLs. SITE_URL is the public origin; the
 * deploy build passes it so prerendered pages carry the right address.
 */
function siteOrigin(): URL {
  try {
    return new URL(process.env.SITE_URL || "http://localhost:3000");
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: siteOrigin(),
  applicationName: "Karthikeya Foods",
  title: { default: "Karthikeya Foods | A spoonful of Andhra", template: "%s | Karthikeya Foods" },
  description: DESCRIPTION,
  icons: { icon: "/brand/emblem.svg", apple: "/brand/emblem.svg" },
  openGraph: {
    type: "website",
    siteName: "Karthikeya Foods",
    locale: "en_IN",
    title: "Karthikeya Foods | A spoonful of Andhra",
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: "Karthikeya Foods | A spoonful of Andhra", description: DESCRIPTION },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#70272B",
  colorScheme: "light",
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
        {children}
      </body>
    </html>
  );
}
