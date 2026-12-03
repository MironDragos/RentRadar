"use client";

import { photoUrl } from "../lib/photos";
import { useT } from "../lib/i18n/client";

/** First photo of a listing, or a neutral placeholder that says there is none. */
export default function PhotoOrPlaceholder({
  file, alt, size = "small", className = "", priority = false,
}: { file: string | null | undefined; alt: string; size?: "small" | "large"; className?: string; priority?: boolean }) {
  const { t } = useT();
  const src = photoUrl(file, size);
  if (!src) {
    return (
      <div className={`flex flex-col items-center justify-center gap-1 bg-tei-soft text-xs text-ink-2 ${className}`}>
        <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M3 10.5 12 4l9 6.5V20H3z" strokeLinejoin="round" />
          <path d="M9.5 20v-5.5h5V20" />
        </svg>
        {t.common.noPhoto}
      </div>
    );
  }
  return (
    // 999.md serves its own resized images; no need to proxy them through Next.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      className={`bg-paper object-cover ${className}`}
    />
  );
}
