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
};

export type CardPage = { items: CardItem[]; total: number; page: number; pageSize: number };
