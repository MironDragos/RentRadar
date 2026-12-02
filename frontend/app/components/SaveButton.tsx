"use client";

import { toggleSaved, useSaved } from "../lib/saved";

export default function SaveButton({ id, withLabel = false, className = "" }: { id: number; withLabel?: boolean; className?: string }) {
  const saved = useSaved().includes(id);
  return (
    <button
      type="button"
      onClick={() => toggleSaved(id)}
      aria-pressed={saved}
      aria-label={saved ? "Scoate din salvate" : "Salvează anunțul"}
      title={saved ? "Salvat" : "Salvează"}
      className={`relative z-10 inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-sm text-sm transition-colors ${
        saved ? "text-ink" : "text-ink-3 hover:text-ink"
      } ${className}`}
    >
      <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
        <path d="M1.5 1.5h11v13L7 10.8 1.5 14.5z" fill={saved ? "currentColor" : "none"} stroke="currentColor"
          strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      {withLabel && <span>{saved ? "Salvat" : "Salvează"}</span>}
    </button>
  );
}
