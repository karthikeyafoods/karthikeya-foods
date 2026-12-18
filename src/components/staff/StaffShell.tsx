"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client/basket";
import { can, type Permission } from "@/lib/roles";
import { StaffContext, type Staff } from "./kit";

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

  if (!staff) return <p className="page py-16 text-ink-soft">Checking your session…</p>;
  const groups = NAV.map((section) => ({ ...section, items: section.items.filter((item) => !item.permission || can(staff, item.permission)) })).filter((section) => section.items.length);
  const isActive = (href: string) => (href === "/staff" ? pathname === "/staff" : pathname === href || pathname.startsWith(href + "/"));
  const current = groups.flatMap((section) => section.items).find((item) => isActive(item.href));
  const menu = (
    <nav aria-label="Administration" className="grid gap-4">
      {groups.map((section) => (
        <div key={section.group}>
          <p className="px-3 text-xs font-semibold uppercase tracking-wide text-ink-soft">{section.group}</p>
          <ul className="mt-1 grid gap-0.5">
            {section.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`block rounded-lg px-3 py-1.5 text-sm no-underline ${isActive(item.href) ? "bg-burgundy text-ivory" : "text-ink hover:bg-cream"}`}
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
      <header className="border-b border-line bg-burgundy text-ivory">
        <div className="page flex flex-wrap items-center justify-between gap-3 py-3">
          <Link href="/staff" className="font-serif text-xl text-ivory no-underline">
            Karthikeya Foods <span className="text-sm text-gold-soft">staff</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span>
              {staff.name} · <span>{staff.roleName}</span>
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
      </header>
      <div className="page flex-1 py-4 lg:grid lg:grid-cols-[14rem_1fr] lg:gap-8 lg:py-8">
        {/* Phones and tablets: the menu folds away above the page. */}
        <details className="mb-4 rounded-xl border border-line bg-ivory lg:hidden">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Menu{current ? ` · ${current.label}` : ""}</summary>
          <div className="px-1 pb-3">{menu}</div>
        </details>
        <aside className="hidden lg:block">{menu}</aside>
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
