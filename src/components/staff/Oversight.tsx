"use client";
/** Audit log, customers, notifications and system settings. All read-only except business settings. */
import { Fragment, useState } from "react";
import { act, Field, label, Loading, Notice, Panel, Pill, rupees, StaffForm, useCan, useStaffData, when } from "./kit";

type AuditEvent = { id: number; at: string; action: string; entityType: string | null; entityId: string | null; reason: string | null; before: unknown; after: unknown; actorRoleKey: string | null; actorName: string | null; actorEmail: string | null; location: string | null };
type Paged<K extends string, T> = { page: number; pages: number; total: number } & Record<K, T[]>;

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center gap-3 text-sm">
      <button type="button" className="btn btn-secondary !px-3 !py-1" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button type="button" className="btn btn-secondary !px-3 !py-1" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

export function AuditLog() {
  const [filters, setFilters] = useState({ q: "", action: "", entity: "", actor: "", location: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), page: String(page) }).toString();
  const state = useStaffData<Paged<"events", AuditEvent>>(`/api/admin/audit?${query}`);
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Audit log</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">Every change made by staff, newest first. Entries cannot be edited or deleted. Passwords, one-time codes and keys are never recorded.</p>
      </div>
      <form
        className="grid grid-cols-2 gap-3 md:grid-cols-4 md:items-end [&_input]:min-w-0"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setFilters(Object.fromEntries(Object.keys(filters).map((key) => [key, String(form.get(key) ?? "").trim()])) as typeof filters);
          setPage(1);
        }}
      >
        <Field label="Search">
          <input name="q" className="field" defaultValue={filters.q} placeholder="Order, SKU, reason…" />
        </Field>
        <Field label="Action starts with">
          <input name="action" className="field" defaultValue={filters.action} placeholder="price." />
        </Field>
        <Field label="Record type">
          <input name="entity" className="field" defaultValue={filters.entity} placeholder="order" />
        </Field>
        <Field label="Person">
          <input name="actor" className="field" defaultValue={filters.actor} placeholder="Name or email" />
        </Field>
        <Field label="Store code">
          <input name="location" className="field" defaultValue={filters.location} />
        </Field>
        <Field label="From">
          <input name="from" type="date" className="field" defaultValue={filters.from} />
        </Field>
        <Field label="To">
          <input name="to" type="date" className="field" defaultValue={filters.to} />
        </Field>
        <button type="submit" className="btn btn-primary !py-2.5">
          Search
        </button>
      </form>
      <Panel title={state.data ? `${state.data.total.toLocaleString("en-IN")} entries` : "Entries"}>
        <Loading state={state} />
        {state.data?.events.length === 0 ? <p className="text-sm text-ink-soft">Nothing matches.</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line text-ink-soft">
              <tr>
                <th className="py-2 pr-3">When</th>
                <th className="pr-3">Who</th>
                <th className="pr-3">Action</th>
                <th className="pr-3">Record</th>
                <th className="pr-3">Store</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {state.data?.events.map((event) => (
                <Fragment key={event.id}>
                  <tr className="cursor-pointer border-b border-line/60 hover:bg-white/60" onClick={() => setOpen(open === event.id ? null : event.id)}>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{when(event.at)}</td>
                    <td className="pr-3">
                      {event.actorName ?? "System"}
                      {event.actorRoleKey ? <span className="block text-xs text-ink-soft">{label(event.actorRoleKey)}</span> : null}
                    </td>
                    <td className="pr-3 font-mono text-xs">{event.action}</td>
                    <td className="pr-3">
                      {event.entityType ? `${label(event.entityType)} ` : ""}
                      <span className="font-mono text-xs">{event.entityId}</span>
                    </td>
                    <td className="pr-3">{event.location ?? ""}</td>
                    <td>{event.reason ?? ""}</td>
                  </tr>
                  {open === event.id ? (
                    <tr className="border-b border-line/60 bg-ivory-deep">
                      <td colSpan={6} className="p-3">
                        <div className="grid gap-3 md:grid-cols-2">
                          <div>
                            <p className="text-xs font-semibold">Before</p>
                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{event.before == null ? "—" : JSON.stringify(event.before, null, 2)}</pre>
                          </div>
                          <div>
                            <p className="text-xs font-semibold">After</p>
                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{event.after == null ? "—" : JSON.stringify(event.after, null, 2)}</pre>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {state.data ? <Pager page={state.data.page} pages={state.data.pages} onPage={setPage} /> : null}
      </Panel>
    </div>
  );
}

type CustomerRow = { id: string; name: string | null; email: string | null; phone: string | null; createdAt: string; paidOrders: number; spentPaise: number; lastOrderAt: string | null };

export function Customers() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const state = useStaffData<Paged<"customers", CustomerRow>>(`/api/admin/customers?${new URLSearchParams({ q, page: String(page) })}`);
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Customers</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">People who signed in on the website. Contact details are private: use them only to serve the customer&apos;s orders.</p>
      </div>
      <Panel
        title={state.data ? `${state.data.total.toLocaleString("en-IN")} customers` : "Customers"}
        actions={
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setQ(String(new FormData(event.currentTarget).get("q") ?? "").trim());
              setPage(1);
            }}
          >
            <input name="q" className="field w-64 !py-1.5" placeholder="Name, email or mobile" aria-label="Search customers" defaultValue={q} />
          </form>
        }
      >
        <Loading state={state} />
        {state.data?.customers.length === 0 ? <p className="text-sm text-ink-soft">No customers found.</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-ink-soft">
              <tr>
                <th className="py-2 pr-3">Customer</th>
                <th className="pr-3">Contact</th>
                <th className="pr-3 text-right">Paid orders</th>
                <th className="pr-3 text-right">Spent</th>
                <th>Last order</th>
              </tr>
            </thead>
            <tbody>
              {state.data?.customers.map((row) => (
                <tr key={row.id} className="border-b border-line/60">
                  <td className="py-1.5 pr-3">
                    {row.name ?? "—"}
                    <span className="block text-xs text-ink-soft">since {when(row.createdAt)}</span>
                  </td>
                  <td className="pr-3">
                    {row.email ?? ""}
                    {row.phone ? <span className="block">{row.phone}</span> : null}
                  </td>
                  <td className="pr-3 text-right tabular-nums">{row.paidOrders}</td>
                  <td className="pr-3 text-right tabular-nums">{rupees(row.spentPaise)}</td>
                  <td>{when(row.lastOrderAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {state.data ? <Pager page={state.data.page} pages={state.data.pages} onPage={setPage} /> : null}
      </Panel>
    </div>
  );
}

type Sent = { id: number; channel: string; destination: string; template: string; summary: string; provider: string; sentAt: string; order: string | null };

export function Notifications() {
  const state = useStaffData<{ notifications: Sent[] }>("/api/admin/notifications");
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Notifications</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">The latest messages sent to customers. Addresses are masked; one-time codes are never stored. &quot;recorded&quot; means no email provider is set up, so the message was logged but not delivered.</p>
      </div>
      <Panel title="Sent messages">
        <Loading state={state} />
        {state.data?.notifications.length === 0 ? <p className="text-sm text-ink-soft">Nothing sent yet.</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-ink-soft">
              <tr>
                <th className="py-2 pr-3">When</th>
                <th className="pr-3">To</th>
                <th className="pr-3">Message</th>
                <th className="pr-3">Order</th>
                <th>Sent by</th>
              </tr>
            </thead>
            <tbody>
              {state.data?.notifications.map((row) => (
                <tr key={row.id} className="border-b border-line/60">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{when(row.sentAt)}</td>
                  <td className="pr-3">
                    {row.destination} <span className="text-xs text-ink-soft">{row.channel}</span>
                  </td>
                  <td className="pr-3">
                    {label(row.template)}
                    <span className="block text-xs text-ink-soft">{row.summary}</span>
                  </td>
                  <td className="pr-3">{row.order ?? ""}</td>
                  <td>
                    <Pill tone={row.provider === "resend" ? "good" : "warn"}>{row.provider === "resend" ? "email" : row.provider}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

type System = {
  release: string;
  environment: string;
  time: string;
  status: "ok" | "attention" | "down";
  checks: {
    migrations: { expected: number; applied: number; state: string };
    jobs: { overdue: number; failed: number; stuck: number };
    reconciliation: { unsettledOlderThan3Days: number; unmatchedDeposits: number; openDiscrepancies: number };
    email: string;
    payments: string;
  };
  problems: string[];
};
type Setting = { label: string; min: number; max: number; value: number | null };

export function SystemSettings() {
  const can = useCan();
  const system = useStaffData<System>("/api/admin/system");
  const settings = useStaffData<{ settings: Record<string, Setting> }>(can("catalogue.view_private_prices") ? "/api/admin/settings" : null);
  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Settings and system</h1>
      {settings.data ? (
        <Panel title="Business settings">
          <div className="grid gap-4">
            {Object.entries(settings.data.settings).map(([key, setting]) => (
              <StaffForm
                key={key}
                submitLabel="Save"
                onSubmit={async (form) => {
                  const result = await act("/api/admin/settings", { key, value: Number(form.get("value")) });
                  if (result.ok) settings.reload();
                  return result;
                }}
              >
                <Field label={setting.label} hint={setting.value == null ? "Not set yet." : undefined}>
                  <input name="value" className="field max-w-48" type="number" min={setting.min} max={setting.max} defaultValue={setting.value ?? ""} required />
                </Field>
              </StaffForm>
            ))}
          </div>
        </Panel>
      ) : null}
      <Panel title="System health">
        <Loading state={system} />
        {system.data ? (
          <div className="grid gap-3 text-sm">
            <p>
              <Pill tone={system.data.status === "ok" ? "good" : system.data.status === "down" ? "bad" : "warn"}>{system.data.status}</Pill> · {system.data.environment} · release {system.data.release} · checked {when(system.data.time)}
            </p>
            {system.data.problems.length ? <Notice tone="error">{system.data.problems.join(" ")}</Notice> : null}
            <ul className="grid gap-1 sm:grid-cols-2">
              <li>
                Database migrations: {system.data.checks.migrations.applied} of {system.data.checks.migrations.expected} ({system.data.checks.migrations.state})
              </li>
              <li>
                Background jobs: {system.data.checks.jobs.overdue} overdue, {system.data.checks.jobs.failed} failed, {system.data.checks.jobs.stuck} stuck
              </li>
              <li>
                Reconciliation: {system.data.checks.reconciliation.unsettledOlderThan3Days} unsettled over 3 days, {system.data.checks.reconciliation.unmatchedDeposits} unmatched deposits, {system.data.checks.reconciliation.openDiscrepancies} open discrepancies
              </li>
              <li>
                Customer email: {system.data.checks.email === "resend" ? "sending" : "not set up (messages are only recorded)"} · Payments: {label(system.data.checks.payments)}
              </li>
            </ul>
          </div>
        ) : null}
      </Panel>
      <Panel title="Backup and recovery">
        <div className="grid gap-2 text-sm">
          <p>Backups are taken outside this screen so that a problem with the website cannot stop them. The procedure is in AWS_DEPLOYMENT_GUIDE.md and docs/handover.md:</p>
          <ul className="list-disc pl-5">
            <li>The managed database keeps automatic daily backups with point-in-time restore (set up when hosting is created).</li>
            <li>
              A logical backup with a manifest: <code>npm run db:backup</code>. Keep the file and its manifest off the server.
            </li>
            <li>
              A restore drill that restores into a scratch database and compares every table: <code>npm run db:drill</code>. Run it monthly and after big changes.
            </li>
            <li>
              Restore over a database only with the owner&apos;s approval: <code>npm run db:restore</code>.
            </li>
          </ul>
          <p className="text-ink-soft">This screen cannot tell when the last backup ran; the hosting console shows that.</p>
        </div>
      </Panel>
    </div>
  );
}
