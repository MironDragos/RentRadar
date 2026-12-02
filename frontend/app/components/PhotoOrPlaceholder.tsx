import { photoUrl } from "../lib/photos";

/** First photo of a listing, or a quiet paper placeholder that says so. */
export default function PhotoOrPlaceholder({
  file, alt, size = "small", className = "", priority = false,
}: { file: string | null | undefined; alt: string; size?: "small" | "large"; className?: string; priority?: boolean }) {
  const src = photoUrl(file, size);
  if (!src) {
    return (
      <div className={`flex items-center justify-center rounded-sm border border-dashed border-rule bg-sheet text-xs text-ink-3 ${className}`}>
        fără poze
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
      className={`rounded-sm bg-sheet object-cover ${className}`}
    />
  );
}
