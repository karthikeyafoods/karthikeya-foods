import type { Metadata } from "next";
import Image from "next/image";
import { FullLogo } from "@/components/Logo";
import { SignIn } from "@/components/staff/SignIn";

export const metadata: Metadata = { title: "Sign in" };

export default function StaffSignInPage() {
  return (
    <main id="main" className="grid flex-1 lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-burgundy lg:block" aria-hidden="true">
        <Image fill alt="" src="/food/table.webp" sizes="55vw" className="object-cover opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#3f0f14] via-[#3f0f14]/40 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-ivory">
          <p className="font-serif text-5xl leading-tight">A spoonful of Andhra.</p>
          <p lang="te" className="mt-3 text-xl text-gold-soft">
            ప్రతి ముద్దలో మన ఇంటి రుచి
          </p>
        </div>
      </div>
      <div className="flex flex-col items-center justify-center gap-8 px-4 py-12">
        <FullLogo width={200} className="fade-up" />
        <SignIn />
      </div>
    </main>
  );
}
