import Link from "next/link";
import { Emblem } from "@/components/Logo";

export function NotFoundView() {
  return (
    <div className="page flex flex-col items-center py-20 text-center">
      <Emblem size={96} className="fade-up" />
      <p className="eyebrow mt-6">Page not found</p>
      <h1 className="mt-2 text-4xl sm:text-5xl">We couldn&apos;t find that page</h1>
      <p className="mt-3 max-w-md text-lg text-ink-soft">It may have moved, or the product may not be on sale right now.</p>
      <p lang="te" className="mt-2 text-gold-ink">ప్రతి ముద్దలో మన ఇంటి రుచి</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/shop" className="btn btn-primary">
          Explore the range
        </Link>
        <Link href="/" className="btn btn-secondary">
          Home
        </Link>
      </div>
    </div>
  );
}
