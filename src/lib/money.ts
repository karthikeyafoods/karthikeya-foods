/** Money is stored as integer paise. ₹139.00 is 13900. */
export function assertPaise(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} must be an integer number of paise.`);
  }
}

export function formatInr(paise: number | null | undefined): string {
  if (paise == null) return "Pending";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

/** A dash, not zero, when the period has no paid orders. */
export function formatAov(paise: number | null): string {
  if (paise == null) return "—";
  return formatInr(paise);
}
