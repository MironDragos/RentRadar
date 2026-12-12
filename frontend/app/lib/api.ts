/** Server-side reads from the RentRadar /v2 API. Data changes nightly. */

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export class ApiError extends Error {
  constructor(public status: number, path: string) {
    super(`API ${status} for ${path}`);
  }
}

export async function apiGet<T>(path: string, params: Record<string, string | undefined> = {}): Promise<T> {
  const qs = new URLSearchParams(
    Object.entries(params).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""),
  ).toString();
  const url = `${API_URL}/v2${path}${qs ? `?${qs}` : ""}`;
  const res = await fetch(url, { next: { revalidate: 3600 } });
  if (!res.ok) throw new ApiError(res.status, path);
  return res.json() as Promise<T>;
}

export type CardItem = {
  id: number;
  offer_type: string;
  property_kind: string;
  price: number;
  price_per_m2: number | null;
  m2: number | null;
  rooms: number | null;
  /** Garsonieră (studio), set by the scraper. */
  studio?: boolean;
  floor: number | null;
  total_floors: number | null;
  land_area: number | null;
  levels: number | null;
  zone: string | null;
  city: string | null;
  thumb: string | null;
  discount_pct: number | null;
  zone_avg_price_m2: number | null;
  last_drop_amount: number | null;
  last_drop_date: string | null;
  repost_count: number;
  first_seen: string | null;
  active: boolean;
  verdict: "under" | "fair" | "over" | null;
  sim_n: number | null;
  sim_scope: "zone" | "2km" | "city" | null;
  sim_median: number | null;
  sim_diff_pct: number | null;
  sim_cheaper_share: number | null;
  sim_points: number[] | null;
  sim_saving: number | null;
};

export type CardPage = { items: CardItem[]; total: number; page: number; pageSize: number };

export type Facets = {
  cities: { name: string; slug: string; count: number }[];
  zones: { name: string; slug: string; count: number; group: "sector" | "suburb" | "other" }[];
  price: { min: number | null; max: number | null };
  m2: { min: number | null; max: number | null };
  land: { min: number | null; max: number | null };
};

export type MapPoints = {
  points: { id: number; lat: number; lon: number; price: number; kind: string; verdict: CardItem["verdict"] }[];
  withoutCoords: number;
  total: number;
  truncated: boolean;
};

/** Merges entries that share a slug (e.g. "Bîc" and "Bic") and drops empty slugs. */
export function mergeBySlug<T extends { slug: string; count: number }>(list: T[]): T[] {
  const out = new Map<string, T>();
  for (const x of list) {
    if (!x.slug) continue;
    const prev = out.get(x.slug);
    if (prev) out.set(x.slug, { ...prev, count: prev.count + x.count });
    else out.set(x.slug, { ...x });
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}

export async function getFacets(params: Record<string, string | undefined>): Promise<Facets> {
  const f = await apiGet<Facets>("/facets", params);
  return { ...f, cities: mergeBySlug(f.cities), zones: mergeBySlug(f.zones) };
}

export type ListingDetail = CardItem & {
  title: string | null;
  street: string | null;
  house_number: string | null;
  housing_type: string | null;
  images: string[];
  lat: number | null;
  lon: number | null;
  link: string | null;
  last_check: string | null;
  posted_at: string | null;
};

export type DetailResponse =
  | { redirectTo: number }
  | {
      listing: ListingDetail;
      history: { date: string; old_price: number; new_price: number }[];
      reposts: { id: number; first_date: string; last_check: string | null; price: number; link: string | null }[];
    };

/** Listing detail, or null when it doesn't exist or is long gone. */
export async function getListing(id: string): Promise<DetailResponse | null> {
  if (!/^\d{1,9}$/.test(id)) return null;
  try {
    return await apiGet<DetailResponse>(`/listings/${id}`);
  } catch (e) {
    // 410: an ad closed long ago, no longer kept for the site.
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) return null;
    throw e;
  }
}

export type TrendPoint = { date: string; avgM2: number; estimated: boolean };
export type RoomsRow = { rooms_group: string; count: number; saleAvgM2: number | null; rentAvg: number | null };
export type ZoneRow = { name: string; slug: string; active: number; saleAvgM2: number | null; rentAvg: number | null; change30dPct: number | null };
export type ZonesResponse = { zones: ZoneRow[]; other: { zones: number; active: number } };
export type ZoneResponse = {
  zone: { name: string; slug: string; city: string };
  numbers: { active: number; saleAvgM2: number | null; rentAvg: number | null; change30dPct: number | null };
  trend: TrendPoint[];
  byRooms: RoomsRow[];
  deals: CardItem[];
  newest: CardItem[];
};
export type StatsResponse = {
  totals: { active: number; sale: number; rent: number; newToday: number; dropsLast7Days: number;
    saleAvgM2: number | null; rentAvg: number | null; change30dPct: number | null };
  trendSale: TrendPoint[];
  trendRent: { date: string; avg: number; estimated: boolean }[];
  byRooms: RoomsRow[];
  byHousing: { housing_type: string; count: number; saleAvgM2: number | null }[];
  houses: { active: number; saleAvgM2: number | null; saleAvg: number | null; rentAvg: number | null };
  supply: { date: string; newCount: number; activeCount: number | null }[];
};

export type SimilarResponse =
  | { redirectTo: number }
  | { scope: CardItem["sim_scope"]; n: number; median: number | null; verdict: CardItem["verdict"]; values: number[]; items: CardItem[] };

export type ServiceKey = "rent" | "sale" | "houses" | "daily";
export type Rooms = Record<string, number | null>;
export type HomeResponse = {
  services: { key: ServiceKey; n: number; under: number; typical: number | null; typicalPpm: number | null; photo: { id: number; thumb: string } | null }[];
  zones: { zone: string; slug: string; lat: number; lon: number; n: number; rent: Rooms; daily: Rooms; salePpm: Rooms; salePrice: Rooms; house: number | null }[];
  trend: { month: string; ppm: number | null }[];
};

export type MarketTab = "chirie" | "vanzare" | "case" | "zi";
export type MarketResponse = {
  tab: MarketTab;
  zone: string | null;
  key: { active: number; median: number | null; medianPpm: number | null; new7: number; underShare: number | null; judgedShare: number | null; cutShare: number | null };
  sectors: {
    zone: string; slug: string; n: number; lat: number | null; lon: number | null; median: number | null; medianPpm: number | null;
    p20: number | null; p80: number | null; rooms: Rooms; newBuild: number | null; oldBuild: number | null;
    medianM2?: number | null; medianLand?: number | null;
  }[];
  rooms: { rooms: string; n: number; median: number | null; medianPpm: number | null }[];
  trend: { month: string; city: number | null; zone: number | null }[];
  supply: { week: string; newAds: number }[];
  cuts: { share: number | null; medianPct: number | null; medianDays: number | null; repostShare: number | null };
  yield: { zone: string; slug: string; rooms: Rooms }[];
};

/** The ads a listing's verdict was computed from, closest price first. */
export async function getSimilar(id: number, limit = 8): Promise<SimilarResponse | null> {
  try {
    return await apiGet<SimilarResponse>(`/listings/${id}/similar`, { limit: String(limit) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
