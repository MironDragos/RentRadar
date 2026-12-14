"use client";

import { useEffect } from "react";
import { API_URL } from "../../lib/api";
import { promoSrc } from "../../lib/promo";

/**
 * Counts a visit from one of our tracked links (?src=…): one beacon to the API,
 * nothing shown. Without ?src= it does nothing; the page never waits for it.
 */
export default function PromoClick({ id }: { id: number }) {
  useEffect(() => {
    const src = promoSrc(window.location.search);
    if (!src) return;
    const url = `${API_URL}/v2/promo/click`;
    // text/plain: a "simple" request, so no CORS preflight.
    const body = new Blob([JSON.stringify({ listing_id: id, src })], { type: "text/plain" });
    try {
      if (navigator.sendBeacon?.(url, body)) return;
    } catch { /* fall back to fetch */ }
    fetch(url, { method: "POST", body, keepalive: true, mode: "no-cors" }).catch(() => {});
  }, [id]);
  return null;
}
