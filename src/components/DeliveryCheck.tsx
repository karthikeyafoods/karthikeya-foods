import { pinStatus } from "@/lib/commerce";

/**
 * PIN code check. A plain GET form back to the product page, so it works
 * without JavaScript and the result can be shared.
 * The serviceable list is still the sample one until the owner supplies PINs (Phase 3).
 */
export function DeliveryCheck({ action, pin }: { action: string; pin: string }) {
  const status = pin ? pinStatus(pin) : null;
  return (
    <form action={action} className="rounded-2xl border border-line bg-white/50 p-4" aria-labelledby="delivery-heading">
      <h2 id="delivery-heading" className="font-sans text-base font-semibold text-ink">
        Check delivery
      </h2>
      <div className="mt-3 flex gap-2">
        <div className="flex-1">
          <label htmlFor="pin" className="sr-only">
            Your 6-digit PIN code
          </label>
          <input
            id="pin"
            name="pin"
            defaultValue={pin}
            inputMode="numeric"
            autoComplete="postal-code"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="6-digit PIN code"
            aria-describedby="pin-result"
            aria-invalid={status === "invalid" ? true : undefined}
            className="field"
          />
        </div>
        <button type="submit" className="btn btn-secondary">
          Check
        </button>
      </div>
      <p id="pin-result" role="status" className="mt-3 min-h-6 text-sm">
        {status === "serviceable" && <span className="font-semibold text-green">We deliver to {pin}.</span>}
        {status === "unserviceable" && <span className="text-burgundy">Sorry, we don&apos;t deliver to {pin} yet.</span>}
        {status === "invalid" && <span className="text-burgundy">Enter a 6-digit PIN code.</span>}
      </p>
    </form>
  );
}
