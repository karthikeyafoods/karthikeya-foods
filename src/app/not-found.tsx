import Link from "next/link";
import { Emblem } from "@/components/Logo";

export default function NotFound() {
  return (
    <div className="page flex flex-col items-center py-20 text-center">
      <Emblem size={96} />
      <h1 className="mt-6 text-4xl">We couldn&apos;t find that page</h1>
      <p className="mt-3 max-w-md text-lg text-ink-soft">It may have moved, or the product may not be on sale right now.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/shop" className="btn btn-primary">
          Explore the Range
        </Link>
        <Link href="/" className="btn btn-secondary">
          Home
        </Link>
      </div>
    </div>
  );
}
