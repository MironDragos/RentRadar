"use client";

import { useState } from "react";
import { useT } from "../../lib/i18n/client";

/** Copies the ready-to-paste text for rental groups, in Romanian or Russian, and says so in a toast. */
export default function GroupTextButton({ ro, ru }: { ro: string; ru: string }) {
  const { t } = useT();
  const [toast, setToast] = useState<string | null>(null);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast(t.listing.groupCopied);
    } catch {
      setToast(t.listing.groupCopyFailed);
    }
    setTimeout(() => setToast(null), 2500);
  };
  return (
    <div className="mt-2.5">
      <p className="mb-1 text-xs text-ink-3">{t.listing.groupText}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-ghost w-full" onClick={() => copy(ro)} title={ro}>{t.listing.groupCopyRo}</button>
        <button type="button" className="btn btn-ghost w-full" onClick={() => copy(ru)} title={ru}>{t.listing.groupCopyRu}</button>
      </div>
      <div role="status" aria-live="polite"
        className={`pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center transition-opacity duration-200 motion-reduce:transition-none ${toast ? "opacity-100" : "opacity-0"}`}>
        {toast && <span className="rounded-md bg-ink px-4 py-2 text-sm text-white shadow">{toast}</span>}
      </div>
    </div>
  );
}
