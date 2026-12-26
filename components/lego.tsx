// What a Lego set looks like, wherever one shows.
import { pictureAt, type LegoSet } from "@/lib/lego";

/** The set's picture, whole and on white, as Lego's own pictures are. Without one, `photoUrl` or the first letter. */
export function SetPicture({ set, photoUrl, className, large = false }: { set: Pick<LegoSet, "name" | "imageUrl">; photoUrl?: string; className: string; /** The width of a phone, at the top of the page. */ large?: boolean }) {
  const url = set.imageUrl ? pictureAt(set.imageUrl, large ? "1000x800p" : "500x500p") : photoUrl;
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center overflow-hidden rounded-md text-3xl font-black text-muted ${set.imageUrl ? "bg-white" : "bg-raised"} ${className}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- straight from the picture's host, or private to the household
        <img src={url} alt="" loading={large ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" className={`h-full w-full ${set.imageUrl ? "object-contain p-1" : "object-cover"}`} />
      ) : (
        set.name[0]?.toUpperCase()
      )}
    </span>
  );
}

/** Rebrickable asks whoever uses its list to say where it comes from. */
export function ByRebrickable({ setNum }: { setNum?: string }) {
  return (
    <a href={setNum ? `https://rebrickable.com/sets/${encodeURIComponent(setNum)}/` : "https://rebrickable.com"} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-muted underline">
      {setNum ? "Its parts and instructions at Rebrickable" : "Set details from Rebrickable"}
    </a>
  );
}
