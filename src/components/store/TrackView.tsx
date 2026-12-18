"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, saveOrderToken } from "@/lib/client/basket";
import { Alert } from "./Summary";

/** Guest tracking: order number + checkout email, then a one-time code by email. */
export function TrackView({ initialReference }: { initialReference: string }) {
  const router = useRouter();
  const [reference, setReference] = useState(initialReference);
  const [contact, setContact] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function requestCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { data } = await api<{ challengeId: string; message: string }>("/api/orders/track", { body: { reference, contact } });
    setBusy(false);
    if (data.ok) {
      setChallengeId(data.challengeId);
      setMessage({ tone: "info", text: data.message });
    } else setMessage({ tone: "error", text: data.error?.message ?? "Something went wrong." });
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { data } = await api<{ reference: string; orderToken: string }>("/api/orders/track/verify", { body: { challengeId, code } });
    setBusy(false);
    if (data.ok) {
      saveOrderToken(data.reference, data.orderToken);
      router.push(`/orders/${data.reference}`);
    } else setMessage({ tone: "error", text: data.error?.message ?? "Something went wrong." });
  }

  return (
    <div className="mt-6 max-w-md space-y-6">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {!challengeId ? (
        <form onSubmit={requestCode} className="space-y-4">
          <div>
            <label htmlFor="reference" className="label">
              Order number
            </label>
            <input id="reference" className="field uppercase" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="KF-…" autoComplete="off" required />
          </div>
          <div>
            <label htmlFor="contact" className="label">
              Email used at checkout
            </label>
            <input id="contact" type="email" className="field" value={contact} onChange={(event) => setContact(event.target.value)} autoComplete="email" required />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Send me a code
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <div>
            <label htmlFor="code" className="label">
              6-digit code
            </label>
            <input id="code" className="field w-40 tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} required />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>
              View my order
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { setChallengeId(null); setCode(""); setMessage(null); }}>
              Start again
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
