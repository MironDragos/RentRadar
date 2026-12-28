"use client";

import { useSyncExternalStore } from "react";
import { useT } from "../../lib/i18n/client";
import { FB_PAGE_URL } from "../../lib/links";
import { fbButtonSrc } from "../../lib/promo";
import { beacon } from "./PromoClick";

const subscribe = () => () => {};

/**
 * For visitors from our Facebook links: a block with a button to the Page.
 * Everyone else (and the server render) gets `children`.
 */
export default function FbPromo({ id, className, children }: { id: number; className: string; children?: React.ReactNode }) {
  const { t } = useT();
  const src = useSyncExternalStore(subscribe, () => fbButtonSrc(window.location.search), () => null);
  if (!src) return children ?? null;
  return (
    <div className={`text-center ${className}`}>
      <p className="font-bold">{t.listing.fbText}</p>
      <a
        className="btn btn-ghost mt-3 h-11 w-full" href={FB_PAGE_URL} rel="noopener"
        onClick={() => { if (!navigator.webdriver) beacon(id, src); }}
      >
        {t.listing.fbButton}
      </a>
    </div>
  );
}
