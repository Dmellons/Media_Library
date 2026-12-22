"use client";
// A trailer that plays where it is. Until it is pressed only YouTube's still is
// loaded, so opening a title does not start a player for every video.
import { useState } from "react";

export function Trailer({ name, videoKey }: { name: string; videoKey: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <figure>
      <div className="relative aspect-video overflow-hidden rounded-[10px] bg-raised">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${videoKey}?autoplay=1&playsinline=1`}
            title={name}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            // YouTube refuses to play when it is not told which site is asking.
            referrerPolicy="strict-origin-when-cross-origin"
            className="absolute inset-0 h-full w-full"
          />
        ) : (
          <button type="button" aria-label={`Play ${name}`} onClick={() => setPlaying(true)} className="absolute inset-0 flex h-full w-full cursor-pointer items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- straight from YouTube, see lib/artwork.ts */}
            <img src={`https://i.ytimg.com/vi/${videoKey}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
            <span aria-hidden="true" className="relative flex size-14 items-center justify-center rounded-full bg-black/70 pl-1 text-2xl text-white">
              ▶
            </span>
          </button>
        )}
      </div>
      <figcaption className="mt-2 truncate text-[13px] text-muted">{name}</figcaption>
    </figure>
  );
}
