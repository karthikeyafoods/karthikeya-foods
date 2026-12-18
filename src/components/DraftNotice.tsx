/** Shown on pages whose wording the owner has not approved yet. */
export function DraftNotice() {
  return (
    <div role="note" className="mb-8 rounded-xl border border-gold bg-gold-soft/50 px-4 py-3 text-sm text-ink">
      <strong>Preview.</strong> We’re still confirming the details on this page.
    </div>
  );
}
