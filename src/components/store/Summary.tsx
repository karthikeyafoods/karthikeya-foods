import { formatInr } from "@/lib/money";

export type QuoteView = {
  lines: Array<{ sku: string; name: string; quantity: number; unitPricePaise: number; mrpPaise: number | null; discountPaise: number; totalPaise: number }>;
  coupon: { code: string; applied: boolean; message: string | null } | null;
  merchandiseGrossPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  grandTotalPaise: number;
  delivery?: { feePaise: number; etaDays: number | null };
  quoteVersion: string;
  pin: string;
};

export type Blocker = { sku: string; code: string; message: string; available?: number };

/** Order totals. Prices include GST; the tax inside them is shown for the invoice. */
export function Totals({ totals }: { totals: { merchandiseGrossPaise: number; discountPaise: number; shippingPaise: number; taxPaise: number; grandTotalPaise: number } }) {
  return (
    <dl className="space-y-2 text-base">
      <Row label="Packs">{formatInr(totals.merchandiseGrossPaise)}</Row>
      {totals.discountPaise > 0 && <Row label="Offer">−{formatInr(totals.discountPaise)}</Row>}
      <Row label="Delivery">{totals.shippingPaise === 0 ? "Free" : formatInr(totals.shippingPaise)}</Row>
      <div className="flex justify-between border-t border-line pt-2 text-lg font-semibold">
        <dt>Total</dt>
        <dd>{formatInr(totals.grandTotalPaise)}</dd>
      </div>
      <p className="text-sm text-ink-soft">Includes {formatInr(totals.taxPaise)} GST.</p>
    </dl>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-soft">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Alert({ tone = "error", children }: { tone?: "error" | "info" | "success"; children: React.ReactNode }) {
  const colours = { error: "border-burgundy bg-burgundy-tint text-burgundy", info: "border-gold bg-ivory-deep text-ink", success: "border-green bg-white text-green" }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl border-l-4 p-3 text-sm ${colours}`}>
      {children}
    </div>
  );
}
