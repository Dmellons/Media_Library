// BoardGameGeek asks every public app that uses its data to show this logo,
// large enough to read, linking back to it. The file is theirs, unchanged; its
// dark lettering needs the light background.
export function PoweredByBgg({ href = "https://boardgamegeek.com", className = "" }: { href?: string; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center self-start ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small local file */}
      <img src="/logos/powered-by-bgg.png" alt="Powered by BoardGameGeek" width={136} height={40} className="rounded-md bg-white px-1" />
    </a>
  );
}
