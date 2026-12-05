import { getDb } from "@/lib/db";
import { formatInr } from "@/lib/money";
import { checkPin } from "@/lib/store/delivery";

/**
 * PIN code check against the owner's delivery list. A plain GET form back to
 * the product page, so it works without JavaScript and the result can be shared.
 */
export async function DeliveryCheck({ action, pin }: { action: string; pin: string }) {
  const result = pin ? await checkPin(await getDb(), pin) : null;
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
            aria-invalid={result?.status === "invalid" ? true : undefined}
            className="field"
          />
        </div>
        <button type="submit" className="btn btn-secondary">
          Check
        </button>
      </div>
      <p id="pin-result" role="status" className="mt-3 min-h-6 text-sm">
        {result?.status === "serviceable" && (
          <span className="font-semibold text-green">
            We deliver to {result.pin}
            {result.etaDays ? ` in about ${result.etaDays} days` : ""}. Delivery {result.feePaise === 0 ? "is free" : `costs ${formatInr(result.feePaise)}`}.
          </span>
        )}
        {result?.status === "unserviceable" && <span className="text-burgundy">Sorry, we don&apos;t deliver to {result.pin} yet.</span>}
        {result?.status === "invalid" && <span className="text-burgundy">Enter a 6-digit PIN code.</span>}
      </p>
    </form>
  );
}
