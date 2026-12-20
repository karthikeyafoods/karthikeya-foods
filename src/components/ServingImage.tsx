import Image from "next/image";

// These are serving illustrations. An uploaded product photograph always wins.
const bowls = new Map<string, [string, boolean]>([
  ["palli-karam-podi", ["breakfast", false]], ["idli-karam-podi", ["breakfast", true]],
  ["horse-gram-podi", ["gram", false]], ["coconut-karam", ["gram", true]],
  ["moringa-podi", ["greens", false]], ["usiri-podi", ["greens", true]],
  ["karivepaku-karam", ["leaf", false]], ["nuvvula-karam", ["leaf", true]],
  ["kandi-podi", ["dal", false]], ["pesara-podi", ["dal", true]],
]);

/**
 * Local brand photographs go through the image optimiser, so phones get a
 * small WebP/AVIF sized to the card instead of the full 1500 px original.
 */
export function ServingImage({ slug, sizes = "(min-width: 1024px) 25vw, 50vw", priority = false }: { slug: string; sizes?: string; priority?: boolean }) {
  const bowl = bowls.get(slug);
  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className={bowl ? "absolute inset-x-0 h-[200%] " + (bowl[1] ? "bottom-0" : "top-0") : "absolute inset-0"}>
        <Image fill alt="" sizes={sizes} preload={priority} className="kf-photo object-cover" src={`/food/${bowl?.[0] ?? "table"}.webp`} />
      </div>
    </div>
  );
}

/** One dish from a two-dish brand photograph (each file holds two square-ish shots, one above the other). */
export function HalfPhoto({ name, half = "top", sizes, className = "" }: { name: string; half?: "top" | "bottom"; sizes: string; className?: string }) {
  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className={`absolute inset-x-0 h-[200%] ${half === "top" ? "top-0" : "bottom-0"}`}>
        <Image fill alt="" sizes={sizes} className={`object-cover ${className}`} src={`/food/${name}.webp`} />
      </div>
    </div>
  );
}
