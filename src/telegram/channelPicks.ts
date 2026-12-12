// Which listings the channel may post: the quality rules (every listing), the
// variety rules (across the three of a day), and the live re-check right before
// posting. See README "The channel".
import type { Pool } from "pg";
import { CARD_SQL, DROPS_JOIN, cheapNewSql, isStudioRow, reusedPhotosSql, type CardRow } from "./card.js";
import { coverPhoto } from "./format.js";
import { signalsOf } from "./signals.js";
import { ZONES } from "./search.js";
import { notJunk } from "../stats/zoneStats.js";
import type { Check, Verify } from "./verify.js";

/** r: monthly rent, s: flats for sale. */
export type PostSvc = "r" | "s";
export const OFFER_OF: Record<PostSvc, string> = { r: "De închiriat lunar", s: "Vând" };

export const RULES = {
  /** Under similar listings by this much, in %: at least min, at most max (deeper is often a typo or bait). */
  minPct: 20,
  maxPct: 45,
  minPhotos: 5,
  /** First seen at most this many days ago. */
  maxAgeDays: 14,
  minM2: 25,
  /** A listing posted in the channel can't come back for this many days. */
  repeatDays: 14,
  /** Live checks per post at most (each one is a request to the source site). */
  maxChecks: 20,
} as const;

/** Upper ends of the low and middle price bands; the third band is above. */
export const PRICE_BANDS: Record<PostSvc, readonly [number, number]> = {
  r: [300, 500],
  s: [60_000, 90_000],
};

export type Candidate = CardRow;

export const priceBand = (svc: PostSvc, price: number) =>
  price <= PRICE_BANDS[svc][0] ? 0 : price <= PRICE_BANDS[svc][1] ? 1 : 2;

/** studio / 1 / 2 / 3+ */
export const roomsBucket = (r: { property_kind: string; rooms: number | null; studio?: boolean | null }) =>
  isStudioRow(r) ? "studio" : (r.rooms ?? 0) >= 3 ? "3+" : String(r.rooms);

/**
 * The order to prefer listings in, as "Caută acum" does: believable discounts
 * (down to −30%) first, biggest first; deeper ones after, closest to −30% first.
 */
export const preference = (pct: number) => (pct > -30 ? pct : 100 - pct);

/**
 * Listings that pass every quality rule except the live check, best first:
 * a good price 20–45% under similar ones, no warning signal, at least 5 photos,
 * first seen in the last 14 days, at least 25 m², in a Chișinău sector, and not
 * posted in the channel in the last 14 days. One row per apartment.
 */
export async function findCandidates(
  db: Pool, svc: PostSvc, today: string, extra: { rooms?: number; limit?: number } = {},
): Promise<Candidate[]> {
  const params: unknown[] = [OFFER_OF[svc], today, [...ZONES], RULES.minPct, RULES.maxPct, RULES.minPhotos,
    RULES.maxAgeDays, RULES.minM2, RULES.repeatDays];
  const roomsSql = extra.rooms ? `AND c.property_kind = 'apartment' AND c.rooms = $${params.push(extra.rooms)}` : "";
  const r = await db.query(
    `WITH ids AS (
       SELECT DISTINCT ON (c.zone, c.property_kind, c.rooms, c.m2, c.price, c.floor) c.id
       FROM listing_card c
       WHERE c.active AND c.canonical_id IS NULL AND c.city = 'Chișinău' AND c.offer_type = $1
         AND c.property_kind IN ('apartment', 'room') AND (c.property_kind = 'room' OR c.rooms IS NOT NULL)
         AND c.zone = ANY($3)
         AND c.verdict = 'under' AND c.sim_diff_pct <= -$4::numeric AND c.sim_diff_pct >= -$5::numeric
         AND cardinality(c.images) >= $6 AND c.first_seen >= $2::date - $7::int AND c.m2 >= $8
         AND ${notJunk("c.price_per_m2", "c.kind_group", "c.offer_type")}
         AND NOT ${reusedPhotosSql("c")} AND NOT ${cheapNewSql("c")}
         AND NOT EXISTS (
           SELECT 1 FROM tg_channel_post p
           WHERE p.kind IN ('rent', 'sale', 'weekly') AND p.posted_on > $2::date - $9::int AND c.id = ANY(p.listing_ids))
         ${roomsSql}
       ORDER BY c.zone, c.property_kind, c.rooms, c.m2, c.price, c.floor, c.id
     )
     SELECT ${CARD_SQL}, false AS was_copy FROM ids JOIN listing_card c USING (id) ${DROPS_JOIN}`,
    params,
  );
  // The same signal rules as the bot's card, to be sure nothing with a ⚠ gets through.
  const rows = (r.rows as Candidate[]).filter((x) => signalsOf(x).length === 0 && coverPhoto(x) !== null);
  rows.sort((a, b) => preference(a.sim_diff_pct!) - preference(b.sim_diff_pct!) || a.id - b.id);
  return extra.limit ? rows.slice(0, extra.limit) : rows;
}

/** Which variety rules a pick had to drop: none, the price bands, or the price bands and the rooms. */
export type Relaxed = "none" | "price" | "price+rooms";
const LEVELS: { relaxed: Relaxed; rooms: boolean; price: boolean }[] = [
  { relaxed: "none", rooms: true, price: true },
  { relaxed: "price", rooms: true, price: false },
  { relaxed: "price+rooms", rooms: false, price: false },
];

/**
 * Three listings from different sectors, if possible also with different rooms
 * buckets and one from each price band. The price-band rule goes first, then
 * the rooms rule; the sector rule never. Among the valid triples, the one with
 * the best-ranked first listing, then second, then third (candidates come best first).
 */
export function pickThree<T extends Candidate>(cands: T[], svc: PostSvc): { picks: T[]; relaxed: Relaxed } | null {
  const n = Math.min(cands.length, 60);
  for (const lv of LEVELS) {
    const ok = (a: T, b: T) =>
      a.zone !== b.zone
      && (!lv.rooms || roomsBucket(a) !== roomsBucket(b))
      && (!lv.price || priceBand(svc, a.price) !== priceBand(svc, b.price));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (!ok(cands[i]!, cands[j]!)) continue;
        for (let k = j + 1; k < n; k++) {
          if (ok(cands[i]!, cands[k]!) && ok(cands[j]!, cands[k]!)) {
            return { picks: [cands[i]!, cands[j]!, cands[k]!], relaxed: lv.relaxed };
          }
        }
      }
    }
  }
  return null;
}

export type CheckLog = (id: number, result: Check) => void;

/**
 * Picks three, re-checks each live, drops any that is gone, changed or can't be
 * read, and picks again, until three pass or nothing is left (null).
 */
export async function pickChecked<T extends Candidate>(
  cands: T[], svc: PostSvc, verify: Verify, onCheck: CheckLog = () => {},
): Promise<{ picks: T[]; relaxed: Relaxed } | null> {
  const seen = new Map<number, Check>();
  let pool = cands;
  for (;;) {
    const pick = pickThree(pool, svc);
    if (!pick) return null;
    for (const p of pick.picks) {
      if (seen.has(p.id)) continue;
      if (seen.size >= RULES.maxChecks) return null;
      const res = await verify(p);
      seen.set(p.id, res);
      onCheck(p.id, res);
    }
    const bad = new Set(pick.picks.filter((p) => seen.get(p.id) !== "ok").map((p) => p.id));
    if (!bad.size) return pick;
    pool = pool.filter((p) => !bad.has(p.id));
  }
}

/** The first candidate (in the given order) that passes the live check, or null. */
export async function firstChecked<T extends Candidate>(cands: T[], verify: Verify, onCheck: CheckLog = () => {}): Promise<T | null> {
  for (const c of cands.slice(0, RULES.maxChecks)) {
    const res = await verify(c);
    onCheck(c.id, res);
    if (res === "ok") return c;
  }
  return null;
}
