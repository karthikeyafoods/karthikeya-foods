"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client/basket";
import { can, type Permission } from "@/lib/roles";
import { StaffContext, type Staff } from "./kit";

const NAV: Array<{ href: string; label: string; permission?: Permission }> = [
  { href: "/staff", label: "Today" },
  { href: "/staff/orders", label: "Orders", permission: "orders.view" },
  { href: "/staff/inventory", label: "Inventory", permission: "inventory.manage" },
  { href: "/staff/imports", label: "Imports", permission: "orders.import" },
  { href: "/staff/reports", label: "Reports", permission: "reports.aggregate" },
  { href: "/staff/finance", label: "Finance", permission: "finance.manage" },
  { href: "/staff/catalogue", label: "Catalogue", permission: "catalogue.view" },
  { href: "/staff/offers", label: "Offers", permission: "offers.manage" },
  { href: "/staff/delivery", label: "Delivery PINs", permission: "orders.view" },
  { href: "/staff/team", label: "Team", permission: "staff.manage" },
];

export function StaffShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [staff, setStaff] = useState<Staff | null>(null);
  const router = useRouter();
  useEffect(() => {
    api<{ staff: Staff }>("/api/staff/session").then(({ status, data }) => {
      if (status === 200) setStaff(data.staff);
      else if (data.error?.code === "password_change_required") router.replace("/staff/password");
      else router.replace(`/staff/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
    });
  }, [router]);

  if (!staff) return <p className="page py-16 text-ink-soft">Checking your session…</p>;
  const items = NAV.filter((item) => !item.permission || can(staff.role, item.permission));
  return (
    <StaffContext.Provider value={staff}>
      <header className="border-b border-line bg-burgundy text-ivory">
        <div className="page flex flex-wrap items-center justify-between gap-3 py-3">
          <Link href="/staff" className="font-serif text-xl text-ivory no-underline">
            Karthikeya Foods <span className="text-sm text-gold-soft">staff</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span>
              {staff.name} · <span className="capitalize">{staff.role}</span>
            </span>
            <Link href="/staff/password" className="text-ivory underline">
              Password
            </Link>
            <button
              type="button"
              className="rounded-full border border-ivory/60 px-3 py-1 text-ivory"
              onClick={async () => {
                await api("/api/staff/session", { method: "DELETE" });
                router.replace("/staff/sign-in");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
        <nav aria-label="Staff" className="page flex gap-1 overflow-x-auto pb-2">
          {items.map((item) => {
            const active = item.href === "/staff" ? pathname === "/staff" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm no-underline ${active ? "bg-ivory text-burgundy" : "text-ivory hover:bg-burgundy-deep"}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main id="main" className="page flex-1 py-6 sm:py-8">
        {children}
      </main>
    </StaffContext.Provider>
  );
}
