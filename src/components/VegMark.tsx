/**
 * The vegetarian / non-vegetarian mark, shown only when the owner has set it
 * for the product: a green square with a green dot (veg), or a brown square
 * with a brown triangle (non-veg).
 */
export function VegMark({ type, size = 16 }: { type: "veg" | "non_veg"; size?: number }) {
  const veg = type === "veg";
  const colour = veg ? "#1f7a3a" : "#7a3b1f";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={veg ? "Vegetarian" : "Non-vegetarian"} className="shrink-0">
      <rect x="1" y="1" width="14" height="14" rx="1.5" fill="#fff" stroke={colour} strokeWidth="1.6" />
      {veg ? <circle cx="8" cy="8" r="3.6" fill={colour} /> : <path d="M8 4.2 12 11.4H4Z" fill={colour} />}
    </svg>
  );
}
