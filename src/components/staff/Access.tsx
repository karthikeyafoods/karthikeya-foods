"use client";
/**
 * Employees, Roles and permissions, and Stores and locations. The server
 * enforces every rule (who may grant what, the last Super Admin, location
 * access); these screens show the choices and report its answers.
 */
import { useMemo, useState } from "react";
import { act, ActionButton, Field, Loading, Notice, Panel, Pill, StaffForm, useCan, useStaff, useStaffData } from "./kit";

type Role = { key: string; name: string; description: string; locationScope: "all" | "assigned"; isDefault: boolean; archived: boolean; permissions: string[]; members: number; editable: boolean };
type PermissionInfo = { key: string; group: string; label: string };
type Member = {
  id: string; email: string; name: string; roleKey: string | null; phone: string | null; counterId?: string | null; locationIds: string[];
  mfaEnabled: boolean; passwordResetRequired: boolean; disabled: boolean; locked: boolean;
};
type Location = {
  id: string; code: string; name: string; kind: string; kindLabel: string; active: boolean; phone: string | null; email: string | null; gstin: string | null; invoicePrefix: string | null;
  address: { line1: string | null; line2: string | null; city: string | null; state: string | null; pin: string | null };
  counters: Array<{ id: string; code: string; name: string; active: boolean }>;
  staff: Array<{ id: string; name: string }>;
};

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

// ---------------------------------------------------------------- employees

export function Employees() {
  const me = useStaff();
  const can = useCan();
  const list = useStaffData<{ staff: Member[] }>("/api/staff/team");
  const roles = useStaffData<{ roles: Role[] }>("/api/staff/roles");
  const places = useStaffData<{ locations: Location[] }>(can("locations.view") ? "/api/admin/locations" : null);
  const [notice, setNotice] = useState<{ text: string; secret?: string; tone?: "ok" | "error" } | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const activeRoles = (roles.data?.roles ?? []).filter((role) => !role.archived);
  const roleName = (key: string | null) => activeRoles.find((role) => role.key === key)?.name ?? key ?? "No role";
  const locationName = (id: string) => places.data?.locations.find((row) => row.id === id)?.name ?? "A closed location";
  const done = (message: string) => (result: { data: Record<string, unknown> }) => {
    setNotice({ text: message, secret: typeof result.data.temporaryPassword === "string" ? result.data.temporaryPassword : undefined, tone: "ok" });
    setEditing(null);
    list.reload();
  };
  const shown = (list.data?.staff ?? []).filter(
    (member) => (!roleFilter || member.roleKey === roleFilter) && (!query || `${member.name} ${member.email}`.toLowerCase().includes(query.toLowerCase())),
  );

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Employees</h1>
      <p className="max-w-3xl text-sm text-ink-soft">
        Each employee has one role, which decides what they may do (see Roles and permissions). Store managers, cashiers, inventory and production staff work only at the locations assigned to them.
      </p>
      {notice ? (
        <Notice tone={notice.tone ?? "ok"}>
          {notice.text}
          {notice.secret ? (
            <>
              {" "}
              Temporary password (shown once, share it privately): <code className="font-mono font-semibold">{notice.secret}</code>. They set up an authenticator and choose their own password on first sign-in.
            </>
          ) : null}
        </Notice>
      ) : null}
      <Panel title="Add an employee">
        <StaffForm
          submitLabel="Add employee"
          className="sm:grid-cols-3"
          onSubmit={async (form) => {
            const result = await act("/api/staff/team", {
              email: text(form, "email"),
              name: text(form, "name"),
              phone: text(form, "phone"),
              role: text(form, "role"),
              counterId: form.get("counterId") || null, locationIds: form.getAll("locationIds").map(String),
            });
            if (result.ok) done(`${text(form, "name")} added.`)(result);
            return result;
          }}
        >
          <Field label="Name">
            <input className="field" name="name" required maxLength={80} />
          </Field>
          <Field label="Email">
            <input className="field" name="email" type="email" required />
          </Field>
          <Field label="Mobile (optional)">
            <input className="field" name="phone" type="tel" inputMode="tel" />
          </Field>
          <Field label="Role">
            <select className="field" name="role" required defaultValue="">
              <option value="" disabled>
                Choose a role
              </option>
              {activeRoles.map((role) => (
                <option key={role.key} value={role.key}>
                  {role.name}
                </option>
              ))}
            </select>
          </Field>
          {places.data?.locations.length ? (
            <fieldset className="sm:col-span-2">
              <legend className="label">Locations (for roles limited to assigned locations)</legend>
              <div className="flex flex-wrap gap-3">
                {places.data.locations.map((location) => (
                  <label key={location.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="locationIds" value={location.id} /> {location.name}
                  </label>
                ))}
              </div>
            <label className="label mt-3 block">Cashier counter
              <select className="field" name="counterId" >
                <option value="">Automatic only at a single-counter store</option>
                {places.data.locations.flatMap(place => place.counters.filter(c => c.active).map(c =>
                  <option key={c.id} value={c.id}>{place.name} · {c.name}</option>))}
              </select>
            </label>
            </fieldset>
          ) : null}
        </StaffForm>
      </Panel>
      <Panel title="Employees">
        <div className="mb-3 flex flex-wrap gap-2">
          <input className="field !w-64" type="search" placeholder="Search name or email" aria-label="Search employees" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="field !w-auto" aria-label="Filter by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
            <option value="">All roles</option>
            {activeRoles.map((role) => (
              <option key={role.key} value={role.key}>
                {role.name}
              </option>
            ))}
          </select>
        </div>
        <Loading state={list} />
        {list.data && shown.length === 0 ? <p className="text-sm text-ink-soft">No one matches.</p> : null}
        <ul className="grid gap-3">
          {shown.map((member) => (
            <li key={member.id} className="grid gap-2 rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <strong>{member.name}</strong> <span className="text-sm text-ink-soft">{member.email}</span>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Pill>{roleName(member.roleKey)}</Pill>
                    {member.locationIds.map((id) => (
                      <Pill key={id}>{locationName(id)}</Pill>
                    ))}
                    {member.disabled ? <Pill tone="bad">disabled</Pill> : null}
                    {member.locked ? <Pill tone="bad">locked</Pill> : null}
                    {!member.mfaEnabled ? <Pill tone="warn">authenticator not set up</Pill> : null}
                    {member.passwordResetRequired ? <Pill tone="warn">temporary password</Pill> : null}
                  </div>
                </div>
                {member.id === me.id ? (
                  <span className="text-xs text-ink-soft">You</span>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className="btn btn-secondary !px-4 !py-2 text-sm" onClick={() => setEditing(editing === member.id ? null : member.id)}>
                      {editing === member.id ? "Close" : "Change role or locations"}
                    </button>
                    <ActionButton
                      label={member.disabled ? "Enable" : "Disable"}
                      confirm={member.disabled ? undefined : `Disable ${member.name}? They are signed out at once.`}
                      run={() => act(`/api/staff/team/${member.id}`, { disabled: !member.disabled })}
                      done={done(`${member.name} ${member.disabled ? "enabled" : "disabled"}.`)}
                    />
                    <ActionButton
                      label="Reset access"
                      confirm={`Give ${member.name} a new temporary password and clear their authenticator?`}
                      run={() => act(`/api/staff/team/${member.id}`, { resetAccess: true })}
                      done={done(`Access reset for ${member.name}.`)}
                    />
                  </div>
                )}
              </div>
              {editing === member.id ? (
                <StaffForm
                  submitLabel="Save changes"
                  className="rounded-lg bg-cream/60 p-3 sm:grid-cols-2"
                  onSubmit={async (form) => {
                    const role = text(form, "role");
                    if (role !== member.roleKey && !window.confirm(`Make ${member.name} ${roleName(role)}? They are signed out and sign in again with the new access.`)) return null;
                    const result = await act(`/api/staff/team/${member.id}`, {
                      ...(role !== member.roleKey ? { role } : {}),
                      ...(places.data ? { counterId: form.get("counterId") || null, locationIds: form.getAll("locationIds").map(String) } : {}),
                    });
                    if (result.ok) done(`${member.name} updated.`)(result);
                    return result;
                  }}
                >
                  <Field label="Role">
                    <select className="field" name="role" defaultValue={member.roleKey ?? ""}>
                      {activeRoles.map((role) => (
                        <option key={role.key} value={role.key}>
                          {role.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {places.data ? (
                    <fieldset>
                      <legend className="label">Locations</legend>
                      {places.data.locations.length === 0 ? <p className="text-sm text-ink-soft">No locations yet. Add them in Stores and locations.</p> : null}
                      <div className="flex flex-wrap gap-3">
                        {places.data.locations.map((location) => (
                          <label key={location.id} className="flex items-center gap-2 text-sm">
                            <input type="checkbox" name="locationIds" value={location.id} defaultChecked={member.locationIds.includes(location.id)} /> {location.name}
                          </label>
                        ))}
                      </div>
            <label className="label mt-3 block">Cashier counter
              <select className="field" name="counterId" defaultValue={member.counterId ?? ""}>
                <option value="">Automatic only at a single-counter store</option>
                {places.data.locations.flatMap(place => place.counters.filter(c => c.active).map(c =>
                  <option key={c.id} value={c.id}>{place.name} · {c.name}</option>))}
              </select>
            </label>
                    </fieldset>
                  ) : null}
                </StaffForm>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- roles and permissions

export function RolesMatrix() {
  const can = useCan();
  const state = useStaffData<{ roles: Role[]; permissions: PermissionInfo[] }>("/api/staff/roles");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const groups = useMemo(() => {
    const out = new Map<string, PermissionInfo[]>();
    for (const permission of state.data?.permissions ?? []) out.set(permission.group, [...(out.get(permission.group) ?? []), permission]);
    return [...out.entries()];
  }, [state.data]);
  const role = state.data?.roles.find((row) => row.key === selected) ?? null;
  const editingAllowed = Boolean(role?.editable && can("roles.manage"));
  const current = draft ?? role?.permissions ?? [];
  const changed = role && draft ? draft.slice().sort().join() !== role.permissions.slice().sort().join() : false;

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Roles and permissions</h1>
      <p className="max-w-3xl text-sm text-ink-soft">
        Choose a role to see what it may do. Changes apply to everyone with that role from their next action. The Super Admin always has everything. Only a Super Admin changes the Admin role, and nobody
        changes the role they hold or grants something they cannot do themselves.
      </p>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Loading state={state} />
      {state.data ? (
        <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
          <Panel title="Roles">
            <ul className="grid gap-1">
              {state.data.roles.map((row) => (
                <li key={row.key}>
                  <button
                    type="button"
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm ${row.key === selected ? "bg-burgundy text-ivory" : "hover:bg-cream"}`}
                    onClick={() => {
                      setSelected(row.key);
                      setDraft(null);
                      setNotice(null);
                    }}
                  >
                    <span className="font-semibold">{row.name}</span>
                    <span className="block text-xs opacity-80">
                      {row.members} {row.members === 1 ? "person" : "people"} · {row.locationScope === "assigned" ? "assigned locations" : "all locations"}
                      {row.archived ? " · archived" : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {can("roles.manage") ? <NewRole onDone={(key) => { state.reload(); setSelected(key); setNotice({ tone: "ok", text: "Role added." }); }} /> : null}
          </Panel>
          {role ? (
            <Panel
              title={role.name}
              actions={
                editingAllowed && changed ? (
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-secondary !px-4 !py-2 text-sm" onClick={() => setDraft(null)}>
                      Undo changes
                    </button>
                    <ActionButton
                      label="Save permissions"
                      variant="primary"
                      confirm={`Save the permissions for ${role.name}? This applies to ${role.members} ${role.members === 1 ? "person" : "people"} at once.`}
                      run={() => act(`/api/staff/roles/${role.key}`, { permissions: current })}
                      done={() => {
                        setNotice({ tone: "ok", text: `${role.name} updated.` });
                        setDraft(null);
                        state.reload();
                      }}
                    />
                  </div>
                ) : null
              }
            >
              <p className="text-sm text-ink-soft">{role.description}</p>
              {!editingAllowed ? <Notice>{role.key === "super_admin" ? "The Super Admin always has every permission." : "You can view this role but not change it."}</Notice> : null}
              <div className="mt-3 grid gap-4 2xl:grid-cols-2">
                {groups.map(([group, permissions]) => (
                  <fieldset key={group} className="min-w-0 rounded-xl border border-line p-3">
                    <legend className="px-1 text-sm font-semibold">{group}</legend>
                    {permissions.map((permission) => (
                      <label key={permission.key} className="flex items-start gap-2 py-1 text-sm">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={current.includes(permission.key)}
                          disabled={!editingAllowed}
                          onChange={(event) => setDraft(event.target.checked ? [...current, permission.key] : current.filter((key) => key !== permission.key))}
                        />
                        <span className="min-w-0">
                          {permission.label} <code className="break-all text-xs text-ink-soft">{permission.key}</code>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
              {editingAllowed && !role.isDefault ? (
                <div className="mt-4">
                  <ActionButton
                    label={role.archived ? "Restore role" : "Archive role"}
                    confirm={role.archived ? undefined : `Archive ${role.name}? It must have no active members.`}
                    run={() => act(`/api/staff/roles/${role.key}`, { archived: !role.archived })}
                    done={() => {
                      setNotice({ tone: "ok", text: `${role.name} ${role.archived ? "restored" : "archived"}.` });
                      state.reload();
                    }}
                  />
                </div>
              ) : null}
            </Panel>
          ) : (
            <Notice>Choose a role on the left.</Notice>
          )}
        </div>
      ) : null}
    </div>
  );
}

function NewRole({ onDone }: { onDone: (key: string) => void }) {
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-semibold">Add a custom role</summary>
      <StaffForm
        submitLabel="Add role"
        className="mt-2"
        onSubmit={async (form) => {
          const key = text(form, "key");
          const result = await act("/api/staff/roles", { key, name: text(form, "name"), description: text(form, "description"), locationScope: text(form, "scope"), permissions: [] });
          if (result.ok) onDone(key.toLowerCase());
          return result;
        }}
      >
        <Field label="Name">
          <input className="field" name="name" required maxLength={60} />
        </Field>
        <Field label="Key" hint="Lowercase letters, digits and _, e.g. senior_cashier">
          <input className="field" name="key" required pattern="[a-z][a-z0-9_]{1,39}" />
        </Field>
        <Field label="Description">
          <input className="field" name="description" maxLength={300} />
        </Field>
        <Field label="Location access">
          <select className="field" name="scope" defaultValue="assigned">
            <option value="assigned">Only assigned locations</option>
            <option value="all">All locations</option>
          </select>
        </Field>
      </StaffForm>
    </details>
  );
}

// ---------------------------------------------------------------- stores and locations

const KINDS = [
  ["warehouse", "Central warehouse"],
  ["kitchen", "Production kitchen"],
  ["store", "Retail store"],
  ["online", "Online shop"],
  ["wholesale", "Wholesale distribution"],
] as const;

export function Locations() {
  const can = useCan();
  const [showClosed, setShowClosed] = useState(false);
  const state = useStaffData<{ locations: Location[] }>(`/api/admin/locations${showClosed ? "?all=1" : ""}`);
  const [notice, setNotice] = useState<string | null>(null);
  const [kind, setKind] = useState("");
  const manage = can("locations.manage");
  const done = (message: string) => () => {
    setNotice(message);
    state.reload();
  };
  const shown = (state.data?.locations ?? []).filter((location) => !kind || location.kind === kind);

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl">Stores and locations</h1>
      <p className="max-w-3xl text-sm text-ink-soft">
        The warehouse, production kitchen, retail stores, the online shop and wholesale each keep their own stock, sales and expenses. Stores have billing counters. Nothing is set up here until you add it.
      </p>
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {manage ? (
        <Panel title="Add a location">
          <StaffForm
            submitLabel="Add location"
            className="sm:grid-cols-3"
            onSubmit={async (form) => {
              const result = await act("/api/admin/locations", {
                code: text(form, "code"), name: text(form, "name"), kind: text(form, "kind"),
                addressLine1: text(form, "line1"), city: text(form, "city"), state: text(form, "state"), pin: text(form, "pin"),
                phone: text(form, "phone"), email: text(form, "email"), gstin: text(form, "gstin"), invoicePrefix: text(form, "prefix"),
              });
              if (result.ok) done(`${text(form, "name")} added.`)();
              return result;
            }}
          >
            <Field label="Code" hint="e.g. STORE-01">
              <input className="field uppercase" name="code" required pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,19}" />
            </Field>
            <Field label="Name">
              <input className="field" name="name" required maxLength={80} />
            </Field>
            <Field label="Type">
              <select className="field" name="kind" required defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {KINDS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Address">
              <input className="field" name="line1" maxLength={120} />
            </Field>
            <Field label="Town or city">
              <input className="field" name="city" maxLength={120} />
            </Field>
            <Field label="State">
              <input className="field" name="state" maxLength={120} />
            </Field>
            <Field label="PIN code">
              <input className="field" name="pin" inputMode="numeric" pattern="[0-9]{6}" />
            </Field>
            <Field label="Phone">
              <input className="field" name="phone" type="tel" />
            </Field>
            <Field label="Email">
              <input className="field" name="email" type="email" />
            </Field>
            <Field label="GSTIN (if registered)">
              <input className="field uppercase" name="gstin" maxLength={15} />
            </Field>
            <Field label="Invoice prefix" hint="Bills here are numbered with this prefix">
              <input className="field uppercase" name="prefix" maxLength={12} />
            </Field>
          </StaffForm>
        </Panel>
      ) : null}
      <Panel title="Locations">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <select className="field !w-auto" aria-label="Filter by type" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">All types</option>
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} /> Show closed locations
          </label>
        </div>
        <Loading state={state} />
        {state.data && shown.length === 0 ? <p className="text-sm text-ink-soft">No locations yet.</p> : null}
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((location) => (
            <li key={location.id} className="grid gap-2 rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>
                  {location.name} <span className="font-mono text-sm text-ink-soft">{location.code}</span>
                </strong>
                <span className="flex gap-1">
                  <Pill>{location.kindLabel}</Pill>
                  {location.active ? null : <Pill tone="bad">closed</Pill>}
                </span>
              </div>
              <p className="text-sm text-ink-soft">
                {[location.address.line1, location.address.city, location.address.state, location.address.pin].filter(Boolean).join(", ") || "No address yet"}
                {location.phone ? ` · ${location.phone}` : ""}
                {location.invoicePrefix ? ` · invoices ${location.invoicePrefix}-…` : ""}
              </p>
              {location.staff.length ? <p className="text-sm">Staff: {location.staff.map((member) => member.name).join(", ")}</p> : null}
              {location.kind === "store" ? (
                <div className="text-sm">
                  Counters:{" "}
                  {location.counters.length
                    ? location.counters.map((counter) => (
                        <span key={counter.id} className="mr-2">
                          {counter.name} ({counter.code}){counter.active ? "" : " paused"}
                          {manage ? (
                            <button
                              type="button"
                              className="ml-1 text-xs underline"
                              onClick={async () => {
                                const result = await act(`/api/admin/locations/${location.code}/counters`, { code: counter.code, active: !counter.active });
                                if (result.ok) done(`${counter.name} ${counter.active ? "paused" : "resumed"}.`)();
                              }}
                            >
                              {counter.active ? "pause" : "resume"}
                            </button>
                          ) : null}
                        </span>
                      ))
                    : "none yet"}
                </div>
              ) : null}
              {manage ? (
                <div className="flex flex-wrap gap-2">
                  {location.kind === "store" ? (
                    <StaffForm
                      submitLabel="Add counter"
                      className="grid-cols-[6rem_1fr_auto] items-end"
                      onSubmit={async (form) => {
                        const result = await act(`/api/admin/locations/${location.code}/counters`, { code: text(form, "code"), name: text(form, "name") });
                        if (result.ok) done("Counter added.")();
                        return result;
                      }}
                    >
                      <Field label="Code">
                        <input className="field uppercase" name="code" required maxLength={10} />
                      </Field>
                      <Field label="Name">
                        <input className="field" name="name" required maxLength={60} />
                      </Field>
                    </StaffForm>
                  ) : null}
                  <ActionButton
                    label={location.active ? "Close location" : "Reopen"}
                    confirm={location.active ? `Close ${location.name}? Staff assigned only here lose access to it.` : undefined}
                    run={() => act(`/api/admin/locations/${location.code}`, { active: !location.active })}
                    done={done(`${location.name} ${location.active ? "closed" : "reopened"}.`)}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
