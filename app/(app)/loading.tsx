/** Stands in for a page while it is read. It fades in, so a quick page never shows it. */
export default function Loading() {
  return (
    <div role="status" className="loading flex flex-col gap-6">
      <span className="sr-only">Loading</span>
      <div className="h-11 w-48 rounded-md bg-raised md:h-[76px] md:w-96" />
      <div className="h-56 rounded-md bg-surface" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3.5">
          <div className="h-16 w-11 shrink-0 rounded-md bg-raised" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-5 w-2/3 rounded-md bg-raised" />
            <div className="h-4 w-1/3 rounded-md bg-surface" />
          </div>
        </div>
      ))}
    </div>
  );
}
