"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Emblem } from "@/components/Logo";

/** Storefront fallback when a page fails to load. Plain words, a way to try again, and a way out. */
export default function SiteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="page flex flex-col items-center py-20 text-center">
      <Emblem size={88} />
      <h1 className="mt-6 text-4xl">Something went wrong on our side</h1>
      <p className="mt-3 max-w-md text-lg text-ink-soft">
        This page did not load. Your basket is safe. Please try again in a moment.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-primary" onClick={() => retry()}>
          Try again
        </button>
        <Link href="/" className="btn btn-secondary">
          Home
        </Link>
      </div>
      <p className="mt-6 text-sm text-ink-soft">
        Still not working?{" "}
        <Link href="/contact" className="font-semibold text-burgundy underline underline-offset-4">
          Contact us
        </Link>
      </p>
    </div>
  );
}
