"use client";

import { useRef, useState } from "react";
import { photoUrl } from "../../lib/photos";

export default function Gallery({ images, alt }: { images: string[]; alt: string }) {
  const urls = images.map((f) => ({ big: photoUrl(f, "large"), small: photoUrl(f, "small") })).filter((u) => u.big);
  const [i, setI] = useState(0);
  const touchX = useRef<number | null>(null);

  if (urls.length === 0) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-sm border border-dashed border-rule bg-sheet text-sm text-ink-3">
        Anunțul nu are poze
      </div>
    );
  }
  const go = (d: number) => setI((x) => (x + d + urls.length) % urls.length);

  return (
    <div>
      <div
        className="relative overflow-hidden rounded-sm bg-sheet outline-none"
        tabIndex={0}
        role="region"
        aria-roledescription="galerie"
        aria-label={`Poze: ${i + 1} din ${urls.length}. Folosește săgețile.`}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(1);
          if (e.key === "ArrowLeft") go(-1);
        }}
        onTouchStart={(e) => (touchX.current = e.touches[0]!.clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0]!.clientX - touchX.current;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urls[i]!.big!} alt={`${alt}, poza ${i + 1}`} referrerPolicy="no-referrer"
          className="aspect-[4/3] w-full object-contain" />
        {urls.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Poza anterioară"
              className="absolute left-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-sm bg-paper/85 text-ink hover:bg-paper">
              <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 1L2 8l6 7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Poza următoare"
              className="absolute right-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-sm bg-paper/85 text-ink hover:bg-paper">
              <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="M2 1l6 7-6 7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            <span className="money absolute bottom-2 right-2 rounded-sm bg-paper/85 px-1.5 py-0.5 text-xs text-ink">
              {i + 1} / {urls.length}
            </span>
          </>
        )}
      </div>
      {urls.length > 1 && (
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {urls.map((u, k) => (
            <button key={k} type="button" onClick={() => setI(k)} aria-label={`Poza ${k + 1}`} aria-current={k === i}
              className={`shrink-0 rounded-sm ${k === i ? "outline-2 outline-offset-1 outline-ink" : "opacity-70 hover:opacity-100"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u.small!} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-14 w-[4.7rem] rounded-sm object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
