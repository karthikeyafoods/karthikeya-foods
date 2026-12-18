import Image from "next/image";

// These are serving illustrations. An uploaded product photograph always wins.
const bowls = new Map<string, [string, boolean]>([
  ["palli-karam-podi", ["breakfast", false]], ["idli-karam-podi", ["breakfast", true]],
  ["horse-gram-podi", ["gram", false]], ["coconut-karam", ["gram", true]],
  ["moringa-podi", ["greens", false]], ["usiri-podi", ["greens", true]],
  ["karivepaku-karam", ["leaf", false]], ["nuvvula-karam", ["leaf", true]],
  ["kandi-podi", ["dal", false]], ["pesara-podi", ["dal", true]],
]);

export function ServingImage({ slug }: { slug: string }) {
  const bowl = bowls.get(slug);
  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className={bowl ? "absolute inset-x-0 h-[200%] " + (bowl[1] ? "bottom-0" : "top-0") : "absolute inset-0"}>
        <Image unoptimized fill alt="" className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
          src={`/food/${bowl?.[0] ?? "table"}.webp`} />
      </div>
    </div>
  );
}
