// Live check of one listing against its source ad: one page fetch, nothing saved.
// GET /v2/listings/:id/verify, and the Facebook tools (fb:draft, fb:reply) before
// they put a listing in front of people.
import type { Pool } from "pg";
import { toEur } from "../config/currency.js";
import { adText, type Conditions } from "../scraper/adText.js";
import { extractAdView, parseAdView } from "../scraper/parse.js";
import { userAgents } from "../scraper/userAgents.js";

export type Verified = {
  /** The ad is online and public. */
  active: boolean;
  /** Its price now, in € (null when gone or unreadable). */
  price: number | null;
  /** Online with the price, m², rooms, zone and offer we have. */
  sameAsDb: boolean;
  /** A single room ("O cameră"), not a whole flat. */
  isRoom: boolean;
};

/** The check plus the ad's own words, without contacts (null when the ad is gone). */
export type VerifiedAd = Verified & { description: string | null; conditions: Conditions | null };

/** What we have stored for the listing. */
export type Stored = {
  link: string; price: number | string; m2: number | string; rooms: number | null;
  zone: string | null; offer_type: string; property_kind: string;
};

/** The source site didn't answer usefully (rate limit, timeout, 5xx): we can't tell. */
export class VerifyUnknown extends Error {}

const TIMEOUT_MS = 8000;
const close = (a: unknown, b: unknown) => Math.abs(Number(a) - Number(b)) <= 1;

export async function verifyAd(l: Stored, fetchImpl: typeof fetch = fetch): Promise<VerifiedAd> {
  const isRoomDb = l.property_kind === "room";
  const gone: VerifiedAd = {
    active: false, price: null, sameAsDb: false, isRoom: isRoomDb, description: null, conditions: null,
  };
  let res: Response;
  try {
    res = await fetchImpl(l.link, {
      headers: { "User-Agent": userAgents[0]! },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err: any) {
    throw new VerifyUnknown(err?.name === "TimeoutError" ? "timeout" : String(err?.message ?? err));
  }
  if (res.status === 404 || res.status === 410) return gone;
  if (res.status === 429 || res.url.includes("request_limit")) throw new VerifyUnknown("rate_limited");
  if (res.status !== 200) throw new VerifyUnknown(`http_${res.status}`);

  const html = await res.text();
  const a: any = extractAdView(html);
  // A 200 page without ad data is the "ad removed" page.
  if (!a) return gone;
  if (a.isExpired === true || (a.state && a.state !== "AD_STATE_PUBLIC")) return gone;

  const text = adText(a, html);
  const parsed = parseAdView(a);
  if (parsed.ok) {
    const now = parsed.listing;
    const sameAsDb = close(now.price, l.price) && close(now.m2, l.m2) && (now.rooms ?? null) === l.rooms
      && (now.zone ?? null) === l.zone && now.offer_type === l.offer_type;
    return { active: true, price: now.price, sameAsDb, isRoom: now.property_kind === "room", ...text };
  }
  // Online but our parser rejects it (e.g. a junk price): say what the price is, never "same".
  const unit = String(a.price?.value?.unit ?? "").replace("UNIT_", "");
  const value = Number(a.price?.value?.value);
  let price: number | null = null;
  try { price = Number.isFinite(value) ? toEur(value, unit) : null; } catch { price = null; }
  return { active: true, price, sameAsDb: false, isRoom: isRoomDb, ...text };
}

/** The stored fields for a listing id, or null. */
export async function storedListing(db: Pool, id: number): Promise<Stored | null> {
  const r = await db.query(
    "SELECT link, price, m2, rooms, zone, offer_type, property_kind FROM listing WHERE id = $1", [id],
  );
  return r.rows[0] ?? null;
}

/** One hour per listing, per server instance (the CDN keeps the answer an hour too). */
const CACHE_MS = 60 * 60 * 1000;
const cache = new Map<number, { at: number; value: VerifiedAd }>();

export async function verifyCached(
  db: Pool, id: number, fetchImpl: typeof fetch = fetch, now = Date.now(),
): Promise<VerifiedAd | null> {
  const hit = cache.get(id);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const stored = await storedListing(db, id);
  if (!stored) return null;
  const value = await verifyAd(stored, fetchImpl);
  if (cache.size > 5000) cache.clear();
  cache.set(id, { at: now, value });
  return value;
}

export const clearVerifyCache = () => cache.clear();
