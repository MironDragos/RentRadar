/** The address the site had until December 2026. Links shared then must keep working. */
import { SITE_URL } from "./seo";

export const OLD_HOST = "rent-radar-front.vercel.app";
/** Opens the old address without a redirect, so it can hand over the ads saved in that browser. */
export const MOVE_SAVED_URL = `https://${OLD_HOST}/salvate?muta=1`;

/**
 * Where a request to the old address belongs on the new one: same path and query
 * (?src= keeps counting). Null for the current address and for the saved-ads handover.
 * The language cookie stays behind on the old address, so a Russian reader is sent to /ru.
 */
export function movedUrl(host: string | null, pathname: string, search: string, langCookie?: string): string | null {
  if (host !== OLD_HOST) return null;
  const q = new URLSearchParams(search);
  if (pathname === "/salvate" && q.get("muta") === "1") return null;
  const to = new URL(SITE_URL);
  const isRu = pathname === "/ru" || pathname.startsWith("/ru/");
  to.pathname = langCookie === "ru" && !isRu && q.get("hl") !== "ro" ? (pathname === "/" ? "/ru" : `/ru${pathname}`) : pathname;
  to.search = search;
  return to.href;
}

/** Ids in the "#s=1,2,3" the old address sends along. */
export function movedIds(hash: string): number[] {
  const m = /^#s=([\d,]+)$/.exec(hash);
  return m ? m[1]!.split(",").map(Number).filter((n) => Number.isSafeInteger(n) && n > 0) : [];
}
