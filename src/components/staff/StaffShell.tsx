"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client/basket";
import { can, type Permission } from "@/lib/roles";
import { StaffContext, type Staff } from "./kit";
import { Emblem } from "@/components/Logo";

type NavItem = { href: string; label: string; permission?: Permission };

/**
 * The administration portal's menu, in the owner's order. A module appears
 * once it is built, and only for people whose role may open it (the server
 * checks again on every call).
 */
export const NAV: Array<{ group: string; items: NavItem[] }> = [
  { group: "Overview", items: [{ href: "/staff", label: "Dashboard" }] },
  {
    group: "Catalogue and stock",
    items: [
      { href: "/staff/catalogue", label: "Products", permission: "catalogue.view" },
      { href: "/staff/inventory", label: "Inventory", permission: "inventory.manage" },
      { href: "/staff/stock", label: "Stock by location and transfers", permission: "locations.view" },
      { href: "/staff/production", label: "Production", permission: "production.manage" },
      { href: "/staff/purchases", label: "Purchases and suppliers", permission: "purchases.manage" },
    ],
  },
  {
    group: "Sales",
    items: [
      { href: "/staff/orders", label: "Online orders", permission: "orders.view" },
      { href: "/staff/customers", label: "Customers", permission: "customers.view" },
      { href: "/pos", label: "Store billing (till)", permission: "pos.bill" },
      { href: "/staff/wholesale", label: "Retailers and wholesale", permission: "wholesale.manage" },
      { href: "/staff/imports", label: "Sales imports", permission: "orders.import" },
      { href: "/staff/locations", label: "Stores and locations", permission: "locations.view" },
      { href: "/staff/delivery", label: "Delivery management", permission: "orders.view" },
      { href: "/staff/offers", label: "Offers and coupons", permission: "offers.manage" },
    ],
  },
  {
    group: "Money",
    items: [
      { href: "/staff/finance", label: "Finance and accounting", permission: "finance.manage" },
      { href: "/staff/reports", label: "Reports", permission: "reports.aggregate" },
    ],
  },
  {
    group: "Website",
    items: [
      { href: "/staff/website", label: "Website management", permission: "website.manage" },
      { href: "/staff/notifications", label: "Notifications", permission: "settings.manage" },
    ],
  },
  {
    group: "People and security",
    items: [
      { href: "/staff/team", label: "Employees", permission: "staff.manage" },
      { href: "/staff/roles", label: "Roles and permissions", permission: "staff.manage" },
      { href: "/staff/audit", label: "Audit log", permission: "audit.view" },
      { href: "/staff/settings", label: "Settings, backup and recovery", permission: "settings.manage" },
    ],
  },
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

  if (!staff)
    return (
      <p role="status" className="page flex items-center gap-3 py-16 text-ink-soft">
        <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-gold border-t-transparent" />
        Checking your session…
      </p>
    );
  const groups = NAV.map((section) => ({ ...section, items: section.items.filter((item) => !item.permission || can(staff, item.permission)) })).filter((section) => section.items.length);
  const isActive = (href: string) => (href === "/staff" ? pathname === "/staff" : pathname === href || pathname.startsWith(href + "/"));
  const current = groups.flatMap((section) => section.items).find((item) => isActive(item.href));
  const menu = (
    <nav aria-label="Administration" className="grid gap-4">
      {groups.map((section) => (
        <div key={section.group}>
          <p className="px-3 text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-gold-ink">{section.group}</p>
          <ul className="mt-1 grid gap-0.5">
            {section.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`block rounded-lg px-3 py-2 text-sm no-underline transition-colors ${isActive(item.href) ? "bg-burgundy font-semibold text-ivory shadow-sm" : "text-ink hover:bg-cream hover:text-burgundy"}`}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
  return (
    <StaffContext.Provider value={staff}>
      <header className="sticky top-0 z-30 border-b-2 border-gold/70 bg-burgundy text-ivory">
        <div className="page flex flex-wrap items-center justify-between gap-3 py-2.5">
          <Link href="/staff" className="flex items-center gap-2.5 font-serif text-xl text-ivory no-underline">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-ivory">
              <Emblem size={32} />
            </span>
            <span>
              Karthikeya Foods <span className="ml-1 rounded-full bg-ivory/15 px-2 py-0.5 align-middle font-sans text-xs font-semibold uppercase tracking-wider text-gold-soft">staff</span>
            </span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline">
              {staff.name} · <span className="text-gold-soft">{staff.roleName}</span>
            </span>
            <Link href="/staff/password" className="text-ivory underline underline-offset-4">
              Password
            </Link>
            <button
              type="button"
              className="min-h-10 rounded-full border border-ivory/60 px-4 text-ivory transition-colors hover:bg-ivory hover:text-burgundy"
              onClick={async () => {
                await api("/api/staff/session", { method: "DELETE" });
                router.replace("/staff/sign-in");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <div className="page flex-1 py-4 lg:grid lg:grid-cols-[14rem_1fr] lg:gap-8 lg:py-8">
        {/* Phones and tablets: the menu folds away above the page. */}
        <details className="kf-menu mb-4 rounded-xl border border-line bg-white/70 lg:hidden">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-sm font-semibold">
            <span aria-hidden="true">☰</span>Menu{current ? ` · ${current.label}` : ""}</summary>
          <div className="kf-menu-panel px-1 pb-3">{menu}</div>
        </details>
        <aside className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6 pr-1">{menu}</div>
        </aside>
        <main id="main" className="min-w-0 [&_.grid>*]:min-w-0">
          {current ? children : (
            <section role="alert" className="rounded-2xl border border-line bg-white p-6">
              <h1 className="text-2xl">This page is restricted</h1>
              <p className="my-4">Your role doesn’t include this page. Ask an administrator if you need access.</p>
              <Link className="btn btn-primary" href="/staff">Back to dashboard</Link>
            </section>
          )}
        </main>
      </div>
    </StaffContext.Provider>
  );
}
