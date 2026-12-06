// Warning signals on a listing: what makes a "deal" look like a typo or a scam.
// See the spec, section 2b. A RentRadar deal and a scam look the same (far
// under similar flats, nice photos), so the bot says so instead of selling it.
import type { Dict } from "./i18n/index.js";

/** Most serious first. */
export type Signal = "suspicious_cheap" | "reused_photos" | "cheap_new";
const ORDER: Signal[] = ["suspicious_cheap", "reused_photos", "cheap_new"];

export type SignalInput = {
  offer_type: string;
  verdict: string | null;
  sim_median: number | null;
  sim_n: number | null;
  sim_diff_pct: number | null;
  /** Days since the flat was first seen (0 = today). */
  days: number | null;
  /** Price under the site's junk floor (sale flat < 500 €/m², house < 300, monthly rent < 4): never compared. */
  junk: boolean;
  /** Phase 3: a photo of this ad is also in an unrelated ad. */
  reused_photos?: boolean;
  /**
   * Checked live, not in our database yet (days is null). Such an ad was posted
   * after the last nightly scrape, so it counts as new.
   */
  estimate?: boolean;
};

export const isRent = (offerType: string) => offerType !== "Vând";

export function signalsOf(r: SignalInput): Signal[] {
  const out = new Set<Signal>();
  // More than 50% under similar flats: 011_similar.sql gives no verdict (typo or bait).
  // A junk price isn't compared at all, but it is the same case.
  const halfUnder = r.sim_median !== null && r.verdict === null && (r.sim_n ?? 0) >= 5
    && r.sim_diff_pct !== null && r.sim_diff_pct < -50;
  if (r.junk || halfUnder) out.add("suspicious_cheap");
  if (r.reused_photos) out.add("reused_photos");
  if (!out.has("suspicious_cheap") && isRent(r.offer_type) && r.sim_diff_pct !== null
      && r.sim_diff_pct <= -30 && (r.days !== null ? r.days <= 3 : !!r.estimate)) {
    out.add("cheap_new");
  }
  return ORDER.filter((s) => out.has(s)).slice(0, 3);
}

/** The warning lines of a card: the signals, then, for rents, always the advance-payment line. */
export function warningLines(r: SignalInput, d: Dict): string[] {
  const lines = signalsOf(r).map((s) => `⚠ ${d.signals[s]}`);
  if (isRent(r.offer_type)) lines.push(d.signals.noAdvance);
  return lines;
}
