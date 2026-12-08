export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 rounded-[8px] bg-line" />
      <div className="h-32 rounded-card border border-line bg-card" />
      <div className="h-64 rounded-card border border-line bg-card" />
    </div>
  );
}
