/**
 * /v2 query parameters → SQL over listing_card (nightly snapshot of listing_enriched).
 * Unknown or invalid values are ignored (never an error).
 */
import { APARTMENT_KINDS, HOUSE_KINDS } from "../types/listing.js";

const OFFERS: Record<string, string> = {
  sale: "Vând",
  rent: "De închiriat lunar",
  daily: "De închiriat pe zi",
};
const KINDS: Record<string, readonly string[]> = {
  apartments: APARTMENT_KINDS,
  houses: HOUSE_KINDS,
  ...Object.fromEntries([...APARTMENT_KINDS, ...HOUSE_KINDS].map((k) => [k, [k]])),
};
const HOUSING: Record<string, string> = { new: "Construcţii noi", secondary: "Secundar" };
const ROOMS: Record<string, string> = { "1": "1", "2": "2", "3": "3", "4": "4+" };

/** € the asked price is under the similar ads' median (negative when over). */
export const SAVING = `CASE WHEN sim_median IS NULL THEN NULL
  WHEN offer_type = 'Vând' THEN round(sim_median * m2 - price, -2)
  ELSE round(sim_median - price) END`;

/**
 * Old ads go after fresh ones in the default orders (site "newest", bot deals), never hidden:
 * first seen over STALE_DAYS ago (with its reposts and copies: first_seen is the earliest), or
 * posted again STALE_REPOSTS+ times. Explicit sorts (price, discount, …) ignore it.
 */
export const STALE_DAYS = 60;
export const STALE_REPOSTS = 3;
export const staleSql = (t = "") =>
  `(coalesce(${t}first_seen < CURRENT_DATE - ${STALE_DAYS}, false) OR coalesce(${t}repost_count, 0) >= ${STALE_REPOSTS})`;

export const SORTS: Record<string, string> = {
  newest: `${staleSql()}, first_seen DESC NULLS LAST, id DESC`,
  price_asc: "price ASC, id DESC",
  price_desc: "price DESC, id DESC",
  ppm_asc: "price_per_m2 ASC NULLS LAST, id DESC",
  discount: "discount_pct DESC NULLS LAST, id DESC",
  drop: "last_drop_date DESC NULLS LAST, last_drop_amount DESC NULLS LAST, id DESC",
  m2_desc: "m2 DESC, id DESC",
  land_desc: "land_area DESC NULLS LAST, id DESC",
  // Price check: biggest discount first, or biggest saving in €.
  value: "sim_diff_pct ASC NULLS LAST, id DESC",
  saving: `(${SAVING.replace(/\s+/g, " ")}) DESC NULLS LAST, id DESC`,
};

export const DEFAULT_CITY = "chisinau";
export const MAX_PAGE_SIZE = 48;
const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE = 1000;

export type ListingFilters = {
  /** City slug, or null for every city. */
  city: string | null;
  offer: string | null;
  kinds: readonly string[] | null;
  rooms: string[] | null;
  zones: string[] | null;
  priceMin?: number; priceMax?: number;
  m2Min?: number; m2Max?: number;
  ppmMax?: number;
  floorMin?: number; floorMax?: number;
  notFirst: boolean; notLast: boolean;
  housing: string | null;
  landMin?: number; landMax?: number;
  levels?: number;
  dropped: boolean; belowAvg: boolean; photos: boolean; withMap: boolean;
  verdict: string | null;
  minDiff?: number;
  bbox: [number, number, number, number] | null;
  days?: number;
  includeInactive: boolean;
  sort: string;
  page: number;
  pageSize: number;
};

const pick = <T>(table: Record<string, T>, key: unknown): T | undefined =>
  typeof key === "string" && Object.hasOwn(table, key) ? table[key] : undefined;

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

const MAX_MONEY = 100_000_000;
const MAX_AREA = 1_000_000;
const MAX_FLOOR = 200;
const MAX_DAYS = 3650;

const num = (v: unknown, max = MAX_MONEY): number | undefined => {
  const s = str(v);
  if (s === undefined) return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
};

/** Whole number in [0, max]; anything else is ignored. */
const int = (v: unknown, max: number): number | undefined => {
  const n = num(v, max);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
};

const flag = (v: unknown) => v === "1" || v === "true";

const VERDICTS = ["under", "fair", "over"];

/** "south,west,north,east" in degrees; anything else is ignored. */
function parseBbox(v: unknown): [number, number, number, number] | null {
  const parts = (str(v) ?? "").split(",").map(Number);
  if (parts.length !== 4 || parts.some((x) => !Number.isFinite(x))) return null;
  const [s, w, n, e] = parts as [number, number, number, number];
  if (s > n || w > e || Math.abs(s) > 90 || Math.abs(n) > 90 || Math.abs(w) > 180 || Math.abs(e) > 180) return null;
  return [s, w, n, e];
}

const csv = (v: unknown): string[] =>
  (str(v) ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export function parseListingFilters(q: Record<string, unknown>): ListingFilters {
  const citySlug = str(q.city) ?? DEFAULT_CITY;
  const rooms = csv(q.rooms).map((r) => pick(ROOMS, r)).filter((r): r is string => !!r);
  const zones = csv(q.zones).map((z) => z.toLowerCase()).filter((z) => /^[a-z0-9-]+$/.test(z));
  const page = Math.max(int(q.page, MAX_PAGE) ?? 1, 1);
  const size = int(q.limit, MAX_MONEY) ?? DEFAULT_PAGE_SIZE;
  return {
    city: citySlug === "all" ? null : citySlug,
    offer: pick(OFFERS, q.offer) ?? null,
    kinds: pick(KINDS, q.kind) ?? null,
    rooms: rooms.length ? [...new Set(rooms)] : null,
    zones: zones.length ? zones : null,
    priceMin: num(q.priceMin), priceMax: num(q.priceMax),
    m2Min: num(q.m2Min, MAX_AREA), m2Max: num(q.m2Max, MAX_AREA),
    ppmMax: num(q.ppmMax),
    floorMin: int(q.floorMin, MAX_FLOOR), floorMax: int(q.floorMax, MAX_FLOOR),
    notFirst: flag(q.notFirst), notLast: flag(q.notLast),
    housing: pick(HOUSING, q.housing) ?? null,
    landMin: num(q.landMin, MAX_AREA), landMax: num(q.landMax, MAX_AREA),
    levels: int(q.levels, MAX_FLOOR),
    dropped: flag(q.dropped), belowAvg: flag(q.belowAvg), photos: flag(q.photos), withMap: flag(q.withMap),
    verdict: typeof q.verdict === "string" && VERDICTS.includes(q.verdict) ? q.verdict : null,
    minDiff: num(q.minDiff, 100),
    bbox: parseBbox(q.bbox),
    days: int(q.days, MAX_DAYS),
    includeInactive: q.active === "all",
    sort: pick(SORTS, q.sort) ? (q.sort as string) : "newest",
    page,
    pageSize: Math.min(Math.max(size, 1), MAX_PAGE_SIZE),
  };
}

export type Where = { sql: string; params: unknown[] };

/**
 * WHERE clause over listing_card (canonical listings only).
 * Apartment-only filters never exclude houses and vice versa, so a filter that
 * doesn't apply to a property type is simply ignored for it.
 * `skip` leaves out one filter (facet counts ignore their own filter).
 */
export function buildWhere(f: ListingFilters, skip: { zones?: boolean; city?: boolean } = {}): Where {
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const c: string[] = ["canonical_id IS NULL"];
  const apt: string[] = []; // apply to apartments only
  const house: string[] = []; // apply to houses only

  if (!f.includeInactive) c.push("active");
  if (f.city && !skip.city) c.push(`slugify(city) = ${p(f.city)}`);
  if (f.offer) c.push(`offer_type = ${p(f.offer)}`);
  else c.push(`offer_type <> 'De închiriat pe zi'`);
  if (f.kinds) c.push(`property_kind = ANY(${p(f.kinds)}::text[])`);
  if (f.zones && !skip.zones) c.push(`slugify(zone) = ANY(${p(f.zones)}::text[])`);
  if (f.priceMin !== undefined) c.push(`price >= ${p(f.priceMin)}`);
  if (f.priceMax !== undefined) c.push(`price <= ${p(f.priceMax)}`);
  if (f.m2Min !== undefined) c.push(`m2 >= ${p(f.m2Min)}`);
  if (f.m2Max !== undefined) c.push(`m2 <= ${p(f.m2Max)}`);
  if (f.ppmMax !== undefined) c.push(`price_per_m2 <= ${p(f.ppmMax)}`);
  if (f.dropped) c.push("last_drop_date IS NOT NULL");
  if (f.belowAvg) c.push("discount_pct > 0");
  if (f.photos) c.push("cardinality(images) > 0");
  if (f.withMap) c.push("lat IS NOT NULL AND lon IS NOT NULL");
  if (f.verdict) c.push(`verdict = ${p(f.verdict)}`);
  if (f.minDiff !== undefined) c.push(`sim_diff_pct <= -${p(f.minDiff)}::numeric`);
  if (f.bbox) {
    const [s, w, n, e] = f.bbox;
    c.push(`lat BETWEEN ${p(s)} AND ${p(n)} AND lon BETWEEN ${p(w)} AND ${p(e)}`);
  }
  if (f.days !== undefined) c.push(`first_seen >= CURRENT_DATE - ${p(f.days)}::int`);

  if (f.rooms) apt.push(`rooms_group = ANY(${p(f.rooms)}::text[])`);
  if (f.floorMin !== undefined) apt.push(`floor >= ${p(f.floorMin)}`);
  if (f.floorMax !== undefined) apt.push(`floor <= ${p(f.floorMax)}`);
  if (f.notFirst) apt.push("floor > 1");
  if (f.notLast) apt.push("total_floors IS NOT NULL AND floor < total_floors");
  if (f.housing) apt.push(`housing_type = ${p(f.housing)}`);

  if (f.landMin !== undefined) house.push(`land_area >= ${p(f.landMin)}`);
  if (f.landMax !== undefined) house.push(`land_area <= ${p(f.landMax)}`);
  if (f.levels !== undefined) house.push(`levels = ${p(f.levels)}`);

  if (apt.length) c.push(`(kind_group = 'houses' OR (${apt.join(" AND ")}))`);
  if (house.length) c.push(`(kind_group = 'apartments' OR (${house.join(" AND ")}))`);

  return { sql: `WHERE ${c.join(" AND ")}`, params };
}

/** Columns every list endpoint returns for a listing card. */
export const CARD_COLUMNS = `id, offer_type, property_kind, price, price_per_m2, m2, rooms, studio, floor,
  total_floors, land_area, levels, zone, city, images[1] AS thumb, discount_pct, zone_avg_price_m2,
  last_drop_amount, to_char(last_drop_date, 'YYYY-MM-DD') AS last_drop_date, repost_count,
  to_char(first_seen, 'YYYY-MM-DD') AS first_seen, active,
  verdict, sim_n, sim_scope, sim_median, sim_diff_pct, sim_cheaper_share, sim_points,
  ${SAVING} AS sim_saving`;

const NUMERIC = ["price", "price_per_m2", "m2", "land_area", "discount_pct", "zone_avg_price_m2",
  "last_drop_amount", "lat", "lon", "sim_median", "sim_diff_pct", "sim_saving"];

/** pg returns NUMERIC as strings; the API returns numbers (or null). */
export function toCard<T extends Record<string, any>>(row: T): T {
  const out: Record<string, any> = { ...row };
  for (const k of NUMERIC) if (out[k] !== undefined && out[k] !== null) out[k] = Number(out[k]);
  if (Array.isArray(out.sim_points)) out.sim_points = out.sim_points.map(Number);
  return out as T;
}
