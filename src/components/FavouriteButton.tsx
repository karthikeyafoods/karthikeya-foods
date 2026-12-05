"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client/basket";

export function FavouriteButton({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "saved" | "signed_out" | "error">("idle");
  return (
    <div className="text-sm">
      <button
        type="button"
        className="inline-flex min-h-12 items-center font-semibold text-burgundy underline underline-offset-4"
        onClick={async () => {
          const result = await api("/api/account/favourites", { body: { slug } });
          setState(result.status === 401 ? "signed_out" : result.data.ok ? "saved" : "error");
        }}
      >
        Save to favourites
      </button>
      <span role="status" className="ml-2">
        {state === "saved" && "Saved to your account."}
        {state === "signed_out" && (
          <>
            <Link href="/account" className="underline">
              Sign in
            </Link>{" "}
            to save favourites.
          </>
        )}
        {state === "error" && "Could not save. Please try again."}
      </span>
    </div>
  );
}
