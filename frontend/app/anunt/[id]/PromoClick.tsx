"use client";

import { useEffect } from "react";
import { API_URL } from "../../lib/api";
import { promoSrc } from "../../lib/promo";

/**
 * Counts a visit from one of our tracked links (?src=…): one beacon to the API,
 * nothing shown. Without ?src= it does nothing; the page never waits for it.
 * A page that is prerendered, prefetched or opened in a background tab (link
 * previews, in-app browser prefetch) only counts once a person actually sees it.
 */
export default function PromoClick({ id }: { id: number }) {
  useEffect(() => {
    const src = promoSrc(window.location.search);
    if (!src || navigator.webdriver) return;
    let sent = false;
    const send = () => {
      if (sent || (document as any).prerendering || document.visibilityState !== "visible") return;
      sent = true;
      cleanup();
      beacon(id, src);
    };
    const cleanup = () => {
      document.removeEventListener("visibilitychange", send);
      document.removeEventListener("prerenderingchange", send);
    };
    document.addEventListener("visibilitychange", send);
    document.addEventListener("prerenderingchange", send);
    send();
    return cleanup;
  }, [id]);
  return null;
}

export function beacon(id: number, src: string) {
  const url = `${API_URL}/v2/promo/click`;
  // text/plain: a "simple" request, so no CORS preflight.
  const body = new Blob([JSON.stringify({ listing_id: id, src })], { type: "text/plain" });
  try {
    if (navigator.sendBeacon?.(url, body)) return;
  } catch { /* fall back to fetch */ }
  fetch(url, { method: "POST", body, keepalive: true, mode: "no-cors" }).catch(() => {});
}
