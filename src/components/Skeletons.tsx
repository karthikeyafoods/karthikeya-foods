/** Loading placeholders shaped like the content they stand in for, so nothing jumps when it arrives. */

export function ProductGridSkeleton({ count = 4, label = "Loading products" }: { count?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}…</span>
      <ul aria-hidden="true" className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {Array.from({ length: count }, (_, index) => (
          <li key={index} className="card overflow-hidden">
            <div className="skeleton aspect-[4/3] !rounded-none" />
            <div className="grid gap-2 p-3 sm:p-4">
              <div className="skeleton h-3 w-16" />
              <div className="skeleton h-5 w-3/4" />
              <div className="skeleton h-3 w-1/3" />
              <div className="skeleton mt-3 h-5 w-20" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProductPageSkeleton() {
  return (
    <div className="page py-8 sm:py-12" role="status" aria-live="polite">
      <span className="sr-only">Loading product…</span>
      <div aria-hidden="true">
        <div className="skeleton h-4 w-48" />
        <div className="mt-6 grid gap-8 md:grid-cols-2 md:gap-12">
          <div className="skeleton aspect-square !rounded-3xl" />
          <div className="grid content-start gap-4">
            <div className="skeleton h-4 w-20" />
            <div className="skeleton h-12 w-3/4" />
            <div className="skeleton h-6 w-1/3" />
            <div className="skeleton h-10 w-40" />
            <div className="skeleton mt-4 h-12 w-56 !rounded-full" />
            <div className="skeleton mt-6 h-28 w-full !rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
