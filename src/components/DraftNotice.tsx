/** Shown on pages whose wording the owner has not approved yet. */
export function DraftNotice() {
  return (
    <div role="note" className="mb-8 rounded-xl border border-gold bg-gold-soft/50 px-4 py-3 text-sm text-ink">
      <strong className="font-semibold">Draft.</strong> This page is waiting for the owner&apos;s approval, and some details are still
      to be filled in.
    </div>
  );
}
