// Checks a deal on 999.md right before it is sent. The nightly data can be a
// few hours (or, for ads not re-read every night, a few days) old: the ad may be
// gone, or the seller may have changed the price, zone or size, which is how a
// flat in Telecentru shows up as a "−49%" deal in Centru.
import { scrape } from "../scraper/scrape.js";

/**
 * ok: still online and as we have it. gone: removed. changed: online, but
 * price/zone/size/rooms differ, so our verdict may be wrong. unknown: 999.md
 * didn't answer (rate limit, network) or the page couldn't be parsed: we can't tell.
 */
export type Check = "ok" | "gone" | "changed" | "unknown";
/** What we have in the database for the ad, to compare with the live page. */
export type Checked = {
  link: string;
  price: number | string;
  m2: number | string;
  zone: string | null;
  rooms: number | null;
  offer_type: string;
};
export type Verify = (l: Checked) => Promise<Check>;

/** No check: every listing is sent as it is in the database (tests, previews). */
export const noCheck: Verify = async () => "ok";

/** The live check with a given scrape function (tests pass a fake). */
export const liveCheckWith = (read: typeof scrape): Verify => async (l) => {
  let r: Awaited<ReturnType<typeof scrape>>;
  try {
    r = await read(l.link);
  } catch (err: any) {
    // scrape throws HTTP_<status> for error pages without ad data.
    return /^HTTP_(404|410)$/.test(err?.message ?? "") ? "gone" : "unknown";
  }
  // Only a page without ad data means the ad was removed. Any other reason
  // (missing_floor, sanity_check, parse_error, ...) is a page we can't read,
  // e.g. after a site change: try again later rather than tell watchers it's gone.
  if ("reason" in r) return r.reason.startsWith("no_adview") ? "gone" : "unknown";
  const now = r.listing;
  const same =
    Math.abs(Number(now.price) - Number(l.price)) <= 1 &&
    Math.abs(Number(now.m2) - Number(l.m2)) <= 1 &&
    (now.zone ?? null) === l.zone &&
    (now.rooms ?? null) === l.rooms &&
    now.offer_type === l.offer_type;
  return same ? "ok" : "changed";
};

export const liveCheck: Verify = liveCheckWith(scrape);
