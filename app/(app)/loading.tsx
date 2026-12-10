/**
 * Shown while a page's data is on its way. It fades in only after a moment, so a page
 * that arrives quickly never flashes grey shapes first.
 */
export default function Loading() {
  return (
    <div className="loading-late space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 animate-pulse rounded-[8px] bg-line" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[84px] animate-pulse rounded-[14px] bg-soft" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-card border border-line bg-card" />
    </div>
  );
}
