// Listings worth showing on Facebook, checked live before they're used.
import type { Pool } from "pg";
import { VerifyUnknown, type Stored, type Verified } from "../api/verify.js";

export type Pick = {
  id: number; zone: string; rooms: number | null; studio: boolean; m2: number; price: number;
  sim_median: number; sim_diff_pct: number; sim_saving: number;
  floor: number | null; total_floors: number | null; housing_type: string | null; street: string | null;
  images: string[]; link: string; property_kind: string; offer_type: string;
};

export const DRAFT_RULES = {
  /** First seen in the last N days. */
  days: 3,
  minM2: 30,
  maxPrice: 700,
  /** Listings per post. */
  count: 3,
} as const;

const COLUMNS = `c.id, c.zone, c.rooms, coalesce(c.studio, false) AS studio, c.m2::float AS m2, c.price::float AS price,
  c.sim_median::float AS sim_median, c.sim_diff_pct::float AS sim_diff_pct,
  round(c.sim_median - c.price)::float AS sim_saving, c.floor, c.total_floors, c.housing_type, c.street,
  coalesce(c.images, '{}') AS images, c.link, c.property_kind, c.offer_type`;

/**
 * Monthly apartment rents in Chișinău, new in the last 3 days, under similar ones
 * (verdict under), 30 m² or more, at most 700 €: biggest € saving first.
 */
export async function draftCandidates(db: Pool, exclude: number[], limit = 40): Promise<Pick[]> {
  const r = await db.query(
    `SELECT ${COLUMNS} FROM listing_card c
     WHERE c.canonical_id IS NULL AND c.active AND c.city = 'Chișinău'
       AND c.offer_type = 'De închiriat lunar' AND c.property_kind = 'apartment'
       AND c.first_seen >= CURRENT_DATE - $1::int AND c.verdict = 'under'
       AND c.m2 >= $2 AND c.price <= $3 AND c.sim_median IS NOT NULL
       AND NOT (c.id = ANY($4::int[]))
     ORDER BY (c.sim_median - c.price) DESC, c.id DESC
     LIMIT $5`,
    [DRAFT_RULES.days, DRAFT_RULES.minM2, DRAFT_RULES.maxPrice, exclude, limit],
  );
  return r.rows;
}

export type VerifyFn = (l: Stored) => Promise<Verified>;
export type CheckLog = (id: number, result: string) => void;

/** A listing passes when it's online, at our price (and m², rooms, zone), and a whole flat. */
export const passes = (v: Verified) => v.active && v.sameAsDb && !v.isRoom;

/**
 * Live-checks candidates in order and keeps the first `n` that pass. Results are
 * remembered in `seen`, so a listing is fetched once per run.
 */
export async function pickVerified(
  cands: Pick[], verify: VerifyFn, n: number, seen = new Map<number, boolean>(), log: CheckLog = () => {},
  ok: (v: Verified) => boolean = passes,
): Promise<Pick[]> {
  const out: Pick[] = [];
  for (const c of cands) {
    if (out.length >= n) break;
    if (!seen.has(c.id)) {
      try {
        const v = await verify(c);
        seen.set(c.id, ok(v));
        log(c.id, ok(v) ? "ok" : !v.active ? "gone" : v.isRoom ? "room" : `changed (now ${v.price} €)`);
      } catch (err) {
        seen.set(c.id, false);
        log(c.id, err instanceof VerifyUnknown ? `unknown (${err.message})` : `error (${(err as Error).message})`);
      }
    }
    if (seen.get(c.id)) out.push(c);
  }
  return out;
}

/** The "shock" offer: the biggest % under the similar listings' median. */
export const shockOf = (picks: Pick[]): Pick =>
  [...picks].sort((a, b) => a.sim_diff_pct - b.sim_diff_pct || b.sim_saving - a.sim_saving)[0]!;

/** A verify that gives up ("unknown") once the budget is spent. */
export function budgeted(verify: VerifyFn, budgetMs = 150_000, now: () => number = Date.now): VerifyFn {
  const start = now();
  return (l: Stored): Promise<Verified> => {
    if (now() - start > budgetMs) return Promise.reject(new VerifyUnknown("budget"));
    return verify(l);
  };
}
