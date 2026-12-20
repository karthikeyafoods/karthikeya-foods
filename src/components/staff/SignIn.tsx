"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/basket";
import { Field, Notice } from "./kit";

type Step = "password" | "enrol_mfa" | "verify_mfa";

function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  // Only this site's staff screens and till: never another site.
  return next && /^\/(staff|pos)(\/|\?|$)/.test(next) ? next : "/staff";
}

async function destination(): Promise<string> {
  const { status, data } = await api("/api/staff/session");
  if (status === 200) return nextPath();
  if (data.error?.code === "password_change_required") return "/staff/password";
  return "/staff/sign-in";
}

export function SignIn() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("password");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrolment, setEnrolment] = useState<{ secret: string; otpauthUri: string } | null>(null);

  async function submitPassword(form: FormData) {
    const { status, data } = await api<{ next: Step | "signed_in" }>("/api/staff/session", { body: { email: form.get("email"), password: form.get("password") } });
    if (status !== 200) return setError(data.error?.message ?? "Could not sign in.");
    // Local development with STAFF_MFA=off: no authenticator step.
    if (data.next === "signed_in") return router.replace(await destination());
    if (data.next === "enrol_mfa") {
      const enrol = await api<{ secret: string; otpauthUri: string }>("/api/staff/mfa/enrol", { body: {} });
      if (enrol.status !== 200) return setError(enrol.data.error?.message ?? "Could not start authenticator set-up.");
      setEnrolment(enrol.data);
    }
    setStep(data.next);
  }

  async function submitCode(form: FormData) {
    const { status, data } = await api("/api/staff/mfa/verify", { body: { code: String(form.get("code") ?? "").replace(/\s/g, "") } });
    if (status !== 200) {
      if (status === 401 && data.error?.code !== "invalid_code") setStep("password");
      return setError(data.error?.message ?? "That code did not work.");
    }
    router.replace(await destination());
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <h1 className="text-3xl">Staff sign-in</h1>
      <p className="mt-1 text-sm text-ink-soft">Password, then the 6-digit code from your authenticator app.</p>
      <form
        key={step}
        className="mt-6 grid gap-4 rounded-2xl border border-line bg-white/60 p-5"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          const form = new FormData(event.currentTarget);
          await (step === "password" ? submitPassword(form) : submitCode(form));
          setBusy(false);
        }}
      >
        {step === "password" ? (
          <>
            <Field label="Email">
              <input className="field" name="email" type="email" autoComplete="username" required />
            </Field>
            <Field label="Password">
              <input className="field" name="password" type="password" autoComplete="current-password" required />
            </Field>
          </>
        ) : (
          <>
            {step === "enrol_mfa" && enrolment ? (
              <div className="grid gap-2 text-sm">
                <p>
                  <strong>Set up your authenticator.</strong> In Google Authenticator, Microsoft Authenticator or 1Password, add an account with this setup key, then enter the code it shows.
                </p>
                <code className="break-all rounded-lg bg-ivory-deep px-3 py-2 font-mono text-base tracking-wider">{enrolment.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
                <a className="text-sm" href={enrolment.otpauthUri}>
                  Open in an authenticator app on this device
                </a>
              </div>
            ) : (
              <p className="text-sm">Enter the code from your authenticator app.</p>
            )}
            <Field label="6-digit code">
              <input className="field font-mono tracking-widest" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
            </Field>
          </>
        )}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Checking…" : step === "password" ? "Continue" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

export function ChangePassword() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto w-full max-w-md">
      <h1 className="text-3xl">Choose a new password</h1>
      <p className="mt-1 text-sm text-ink-soft">At least 12 characters. Your other signed-in devices will be signed out.</p>
      <form
        className="mt-6 grid gap-4 rounded-2xl border border-line bg-white/60 p-5"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          if (form.get("newPassword") !== form.get("confirm")) return setError("The two new passwords do not match.");
          setBusy(true);
          setError(null);
          const { status, data } = await api("/api/staff/password", { body: { currentPassword: form.get("currentPassword"), newPassword: form.get("newPassword") } });
          setBusy(false);
          if (status === 401 && data.error?.code === "unauthorized") return router.replace("/staff/sign-in?next=/staff/password");
          if (status !== 200) return setError(data.error?.message ?? "Could not change your password.");
          router.replace("/staff");
        }}
      >
        <Field label="Current or temporary password">
          <input className="field" name="currentPassword" type="password" autoComplete="current-password" required />
        </Field>
        <Field label="New password">
          <input className="field" name="newPassword" type="password" autoComplete="new-password" minLength={12} required />
        </Field>
        <Field label="New password again">
          <input className="field" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
        </Field>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </div>
  );
}
