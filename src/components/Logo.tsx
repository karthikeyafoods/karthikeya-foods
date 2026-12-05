import Image from "next/image";

/** The emblem from the official logo pack (viewBox crop only; artwork and proportions unchanged). */
export function Emblem({ size = 48, className }: { size?: number; className?: string }) {
  const width = Math.round((size * 600) / 721);
  return <Image src="/brand/emblem.svg" alt="" width={width} height={size} className={className} priority />;
}

/** The full logo with the KARTHIKEYA FOODS wordmark, at its original 1493 × 1150 proportions. */
export function FullLogo({ width = 280, className }: { width?: number; className?: string }) {
  const height = Math.round((width * 1150) / 1493);
  return <Image src="/brand/karthikeya-foods.svg" alt="Karthikeya Foods" width={width} height={height} className={className} />;
}
