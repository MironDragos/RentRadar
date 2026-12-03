"use client";

import { useState } from "react";
import { useT } from "../../lib/i18n/client";

export default function ShareButton({ title }: { title: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn btn-ghost w-full" onClick={async () => {
      const url = window.location.href;
      try {
        if (navigator.share) await navigator.share({ title, url });
        else {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }
      } catch {
        /* share sheet closed */
      }
    }}>
      {copied ? t.listing.copied : t.listing.share}
    </button>
  );
}
