import type { Currency } from "../config/currency.js";

export const APARTMENT_KINDS = ["apartment", "room"] as const;
export const HOUSE_KINDS = ["house", "duplex", "townhouse"] as const;
export type PropertyKind = (typeof APARTMENT_KINDS)[number] | (typeof HOUSE_KINDS)[number];

export const isHouseKind = (kind: string): boolean =>
  (HOUSE_KINDS as readonly string[]).includes(kind);

export type Listing = {
  id?: number;
  id_extern: string;
  offer_type: string;
  title: string;
  /** Price in EUR, derived from price_original + currency. */
  price: number;
  price_original: number;
  currency: Currency;
  zone: string;
  city: string;
  street: string;
  houseNumber: string;
  m2: number;
  /** Null for houses. */
  rooms: number | null;
  /** Null for houses. */
  floor: number | null;
  /** Ari; houses only. */
  land_area: number | null;
  /** Houses only. */
  levels: number | null;
  /** "Fond locativ"; apartments only. */
  housing_type: string | null;
  property_kind: PropertyKind;
  /** Photo file names on 999.md's image server (first = cover). */
  images: string[];
  /** A garsonieră (studio): see isStudio in src/scraper/parse.ts. Missing = false. */
  studio?: boolean;
  /** Map point; null when the ad has none or 999.md marks it invalid. */
  lat: number | null;
  lon: number | null;
  /** Floors in the building; apartments only. */
  total_floors: number | null;
  /** When the ad was posted (ISO). */
  posted_at: string | null;
};
