import Link from "next/link";
import { FSSAI_LICENCE_NUMBER } from "@/lib/business";
import { FullLogo } from "./Logo";

const LINKS = [
  { href: "/about", label: "Our story" },
  { href: "/serving-ideas", label: "Serving ideas" },
  { href: "/help", label: "Help" },
  { href: "/delivery", label: "Delivery" },
  { href: "/returns", label: "Returns and refunds" },
  { href: "/privacy", label: "Privacy" },
  { href: "/contact", label: "Contact us" },
];

export function SiteFooter() {
  return (
    <footer className="mt-12 border-t border-line bg-ivory-deep">
      <div className="page grid gap-10 py-12 md:grid-cols-[auto_1fr] md:items-start">
        <FullLogo width={150} />
        <nav aria-label="Footer">
          <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="flex min-h-12 items-center text-ink hover:text-burgundy hover:underline">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="page border-t border-line py-6 text-sm text-ink-soft">
        <p>Karthikeya Foods. Andhra podis and pickles. Prices include all taxes.</p>
        <p className="mt-1">FSSAI Lic. No. {FSSAI_LICENCE_NUMBER}</p>
      </div>
    </footer>
  );
}
