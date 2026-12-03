"use client";

import { toggleSaved, useSaved } from "../lib/saved";
import { useT } from "../lib/i18n/client";

/** Heart toggle. "overlay" sits on a photo; withLabel is a full button. */
export default function SaveButton({ id, withLabel = false, overlay = false, className = "" }: {
  id: number; withLabel?: boolean; overlay?: boolean; className?: string;
}) {
  const { t } = useT();
  const saved = useSaved().includes(id);
  const look = overlay
    ? `size-10 rounded-full bg-sheet/90 shadow-sm hover:bg-sheet ${saved ? "text-over" : "text-ink-2 hover:text-ink"}`
    : withLabel
      ? `btn btn-ghost ${saved ? "bg-tei-soft" : ""}`
      : `min-h-10 min-w-10 rounded-full ${saved ? "text-over" : "text-ink-3 hover:text-ink"}`;
  return (
    <button type="button" onClick={() => toggleSaved(id)} aria-pressed={saved}
      aria-label={saved ? t.common.unsave : t.common.save} title={saved ? t.common.saved : t.common.save}
      className={`relative z-10 inline-flex items-center justify-center gap-1.5 transition-colors ${look} ${className}`}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.6 5c2.1 0 3.6 1.2 5.4 3.2C13.8 6.2 15.3 5 17.4 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z"
          fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      {withLabel && <span>{saved ? t.common.saved : t.common.save}</span>}
    </button>
  );
}
