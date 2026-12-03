/** The price check (computed nightly against similar ads) put into words and numbers. */
import { fmt, plural, type Dict, type Lang } from "./i18n";
import { eur } from "./format";
import { isSale, zoneName } from "./text";

export type Level = "under" | "fair" | "over";

export type SimFields = {
  offer_type: string; price: number; m2: number | null; zone: string | null;
  verdict?: string | null; sim_n?: number | null; sim_scope?: string | null; sim_median?: number | null;
  sim_diff_pct?: number | null; sim_cheaper_share?: number | null; sim_points?: number[] | null; sim_saving?: number | null;
};

export type Verdict = {
  level: Level; label: string; sentence: string; tile: string;
  /** "−29% (−225 €)" / "+18% (+150 €)"; null for a fair price. */
  badge: string | null;
  n: number; median: number; value: number; points: number[];
};

/** The compared value: €/m² for sales, the asked price for rents. */
export const comparedValue = (x: SimFields) =>
  isSale(x.offer_type) && x.m2 ? x.price / x.m2 : x.price;

export function where(lang: Lang, t: Dict, scope: string | null | undefined, zone: string | null): string {
  if (scope === "zone" && zone) return fmt(t.verdict.whereZone, { zone: zoneName(lang, zone) });
  if (scope === "2km") return t.verdict.where2km;
  return t.verdict.whereCity;
}

/** Signed money with a real minus sign and no rounding surprises. */
const signed = (n: number, sign: "−" | "+") => `${sign}${eur(Math.abs(n))}`;

export function verdictOf(lang: Lang, t: Dict, x: SimFields): Verdict | null {
  if (!x.verdict || !x.sim_median || x.sim_diff_pct === null || x.sim_diff_pct === undefined || !x.sim_n) return null;
  const level = x.verdict as Level;
  const share = x.sim_cheaper_share ?? 5;
  const w = where(lang, t, x.sim_scope, x.zone);
  const pct = Math.round(Math.abs(x.sim_diff_pct));
  const saving = x.sim_saving ?? 0;
  let sentence: string, tile: string, badge: string | null = null;
  if (level === "under") {
    sentence = fmt(t.verdict.underSentence, { k: share, where: w });
    tile = fmt(t.verdict.tileUnder, { k: share });
    badge = `−${pct}%${saving ? ` (${signed(saving, "−")})` : ""}`;
  } else if (level === "over") {
    sentence = fmt(t.verdict.overSentence, { k: 10 - share, where: w });
    tile = fmt(t.verdict.tileOver, { k: 10 - share });
    badge = `+${pct}%${saving ? ` (${signed(saving, "+")})` : ""}`;
  } else {
    sentence = fmt(t.verdict.fairSentence, { where: w });
    tile = t.verdict.tileFair;
  }
  return {
    level, label: t.verdict[level], sentence, tile, badge,
    n: x.sim_n, median: x.sim_median, value: comparedValue(x), points: x.sim_points ?? [],
  };
}

/** "Comparat cu 306 anunțuri asemănătoare." */
export const comparedLine = (lang: Lang, t: Dict, n: number) =>
  fmt(t.verdict.compared, { n, ads: plural(lang, n, t.common.ads) });

/**
 * Bead positions (0–100%) for the similar ads and this ad. The ends are the
 * 5th and 95th percentiles, stretched to include this ad's own value.
 */
export function beads(points: number[], value: number): { dots: number[]; me: number; lo: number; hi: number } {
  if (points.length < 3) return { dots: [], me: 50, lo: value, hi: value };
  const lo = Math.min(points[1]!, value), hi = Math.max(points[points.length - 2]!, value);
  const w = hi - lo || 1;
  const x = (v: number) => Math.min(100, Math.max(0, ((v - lo) / w) * 100));
  return { dots: points.slice(1, -1).map(x), me: x(value), lo, hi };
}
