"use client";
/**
 * Shared pieces for the staff app. Screens call the /api routes, which enforce
 * every permission on the server; the role checks here only hide buttons a
 * person could not use anyway.
 */
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client/basket";
import { can, type LocationScope, type Permission, type StaffRole } from "@/lib/roles";

/** The signed-in staff member, from /api/staff/session (permissions as the server sees them now). */
export type Staff = {
  id: string;
  email: string;
  name: string;
  role: StaffRole | null;
  roleKey: string;
  roleName: string;
  permissions: Permission[];
  locationScope: LocationScope;
  locationIds: string[];
};

export const StaffContext = createContext<Staff | null>(null);

export function useStaff(): Staff {
  const staff = useContext(StaffContext);
  if (!staff) throw new Error("useStaff outside the staff shell");
  return staff;
}

export function useCan(): (permission: Permission) => boolean {
  const staff = useStaff();
  return (permission) => can(staff, permission);
}

type Loaded<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void };

/** GET a staff endpoint; reload() fetches again. */
export function useStaffData<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path: null, data: null, error: null });
  const [tick, setTick] = useState(0);
  const router = useRouter();
  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path).then(({ status, data }) => {
      if (!live) return;
      if (status === 401) router.replace(`/staff/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
      setState(status >= 200 && status < 300 ? { path, data: data as T, error: null } : { path, data: null, error: data.error?.message ?? "Something went wrong." });
    });
    return () => {
      live = false;
    };
  }, [path, tick, router]);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  const current = state.path === path;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: !current, reload };
}

export type ActResult = { ok: boolean; status: number; message: string | null; data: Record<string, unknown> };

/** POST (or other method) to a staff endpoint and report the outcome in plain words. */
export async function act(path: string, body: unknown = {}, method = "POST"): Promise<ActResult> {
  const { status, data } = await api(path, { method, body });
  const ok = status >= 200 && status < 300 && data.ok !== false;
  let message = ok ? null : (data.error?.message ?? "Something went wrong.");
  const details = data.error?.details as unknown;
  if (!ok && Array.isArray(details) && details.length) {
    message += " " + details.map((item: { row?: number; reason?: string }) => (item.row ? `Row ${item.row}: ${item.reason}` : item.reason)).join(" ");
  }
  return { ok, status, message, data: data as Record<string, unknown> };
}

/** A button that runs an action, shows progress, and reports errors next to itself. */
export function ActionButton({
  label,
  busyLabel,
  run,
  done,
  confirm,
  variant = "secondary",
  disabled,
}: {
  label: string;
  busyLabel?: string;
  run: () => Promise<ActResult>;
  done?: (result: ActResult) => void;
  confirm?: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        className={`btn ${variant === "primary" ? "btn-primary" : "btn-secondary"} !px-4 !py-2 text-sm`}
        disabled={busy || disabled}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setError(null);
          const result = await run();
          setBusy(false);
          if (result.ok) done?.(result);
          else setError(result.message);
        }}
      >
        {busy ? (busyLabel ?? "Working…") : label}
      </button>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </span>
  );
}

/** A form whose submit posts the collected values. */
export function StaffForm({
  submitLabel,
  onSubmit,
  children,
  className = "",
}: {
  submitLabel: string;
  onSubmit: (form: FormData) => Promise<ActResult | string | null>;
  children: ReactNode;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  return (
    <form
      className={`grid gap-3 ${className}`}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        setBusy(true);
        setMessage(null);
        const result = await onSubmit(new FormData(form));
        setBusy(false);
        if (typeof result === "string") setMessage({ tone: "error", text: result });
        else if (result && !result.ok) setMessage({ tone: "error", text: result.message ?? "Something went wrong." });
        else form.reset();
      }}
    >
      {children}
      <div>
        <button type="submit" className="btn btn-primary !px-5 !py-2 text-sm" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </form>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-semibold text-ink">{label}</span>
      {children}
      {hint ? <span className="text-xs text-ink-soft">{hint}</span> : null}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "ok"; children: ReactNode }) {
  const styles = {
    info: "border-line bg-ivory-deep text-ink",
    error: "border-burgundy bg-burgundy-tint text-burgundy-deep",
    ok: "border-green bg-green-tint text-green",
  }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`fade-up rounded-lg border border-l-4 px-3 py-2 text-sm ${styles}`}>
      {children}
    </p>
  );
}

export function Pill({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "warn" | "good" | "bad" }) {
  const styles = { plain: "bg-ivory-deep text-ink-soft", warn: "bg-gold-soft text-ink", good: "bg-green-tint text-green", bad: "bg-burgundy-tint text-burgundy" }[tone];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles}`}>{children}</span>;
}

export function Panel({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white/80 p-4 shadow-[var(--shadow-card)] sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Loading({ state }: { state: { loading: boolean; error: string | null } }) {
  if (state.error) return <Notice tone="error">{state.error}</Notice>;
  if (state.loading)
    return (
      <div role="status" className="grid gap-2" aria-live="polite">
        <span className="sr-only">Loading…</span>
        <div aria-hidden="true" className="skeleton h-4 w-2/3" />
        <div aria-hidden="true" className="skeleton h-4 w-1/2" />
        <div aria-hidden="true" className="skeleton h-4 w-3/5" />
      </div>
    );
  return null;
}

export const rupees = (paise: number | null | undefined) =>
  paise == null
    ? "—"
    : `${paise < 0 ? "−" : ""}₹${(Math.abs(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "129.50" → 12950; blank → null; anything else → NaN. */
export function toPaise(value: FormDataEntryValue | null): number | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  return Math.round(Number(text) * 100);
}

export const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

export const when = (iso: string | Date | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—";

export function statusTone(status: string): "plain" | "warn" | "good" | "bad" {
  if (["paid", "invoiced", "delivered", "released", "approved", "processed"].includes(status)) return "good";
  if (["late_capture_review", "held", "pending", "packing", "unreleased"].includes(status)) return "warn";
  if (["cancelled", "failed", "expired", "written_off", "returned", "refunded"].includes(status)) return "bad";
  return "plain";
}

export const label = (value: string) => value.replace(/_/g, " ");
