// The household's own photos of a copy: small ones that open full size.
import { removePhoto } from "@/app/actions";
import { photoUrl } from "@/lib/labels";
import { Sheet } from "./sheet";
import { Submit } from "./submit";

/** `of` names the copy, for screen readers and the title of the sheet. */
export function CopyPhotos({ ids, of, className }: { ids: string[]; of: string; className: string }) {
  return ids.map((id, i) => {
    const name = `Your photo of ${of}${ids.length > 1 ? ` (${i + 1} of ${ids.length})` : ""}`;
    return (
      <Sheet
        key={id}
        title={name}
        buttonLabel={name}
        buttonClassName={`shrink-0 overflow-hidden rounded-md ${className}`}
        label={
          // eslint-disable-next-line @next/next/no-img-element -- private to the household, so not for next/image
          <img src={photoUrl(id)} alt="" loading="lazy" className="h-full w-full object-cover" />
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
        <img src={photoUrl(id)} alt={name} loading="lazy" className="max-h-[65dvh] w-full rounded-lg object-contain" />
        <form action={removePhoto}>
          <input type="hidden" name="photoId" value={id} />
          <Submit className="min-h-11 text-[13px] text-muted underline">Delete this photo</Submit>
        </form>
      </Sheet>
    );
  });
}
