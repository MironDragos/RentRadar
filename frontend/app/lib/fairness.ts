import { pct } from "./format";

/** Gaps smaller than this are noise: the price is ordinary for the zone. */
const NOISE = 5;
const FAR = 15;
/** ±30% spans the whole meter. */
const SPAN = 30;

export type Fairness = { level: -2 | -1 | 0 | 1 | 2; label: string; position: number };

/**
 * Where a listing's price sits against comparable listings in its zone.
 * `discountPct` is the API's discount_pct: positive = under the average.
 */
export function fairness(discountPct: number | null | undefined): Fairness | null {
  if (discountPct === null || discountPct === undefined || !Number.isFinite(discountPct)) return null;
  const d = discountPct;
  const position = Math.min(0.96, Math.max(0.04, 0.5 - d / (2 * SPAN)));
  if (Math.abs(d) < NOISE) return { level: 0, label: "Preț obișnuit pentru zonă", position };
  if (d > 0) return { level: d >= FAR ? -2 : -1, label: `Cu ${pct(d)} sub media zonei`, position };
  return { level: -d >= FAR ? 2 : 1, label: `Cu ${pct(-d)} peste media zonei`, position };
}
