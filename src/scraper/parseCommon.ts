import { isCurrency, toEur, type Currency } from "../config/currency.js";
import { normalizeHouseNumber, normalizePlace, normalizeStreet, normalizeZone } from "./normalize.js";

export const OFFER_TYPES = ["Vând", "De închiriat lunar", "De închiriat pe zi"];

/** Fields every 999.md listing has, apartment or house. */
export type CommonFields = {
  id_extern: string;
  title: string;
  offer_type: string;
  price: number;
  price_original: number;
  currency: Currency;
  zone: string;
  city: string;
  street: string;
  houseNumber: string;
  images: string[];
  lat: number | null;
  lon: number | null;
  posted_at: string | null;
};

const MAX_IMAGES = 30;
const IMAGE_FILE = /^[\w-]+\.(jpe?g|png|webp)$/i;

function parseImages(a: any): string[] {
  const v = a.images?.value;
  if (!Array.isArray(v)) return [];
  return v.filter((f: unknown) => typeof f === "string" && IMAGE_FILE.test(f)).slice(0, MAX_IMAGES);
}

function parseMapPoint(a: any): { lat: number | null; lon: number | null } {
  const v = a.mapPoint?.value;
  const lat = Number(v?.lat);
  const lon = Number(v?.lon);
  if (!v || v.is_invalid || !Number.isFinite(lat) || !Number.isFinite(lon)) return { lat: null, lon: null };
  return { lat, lon };
}

/** Value of a control in the "Caracteristici" group, or undefined. */
export function characteristic(a: any, title: string): any {
  const car = a?.groups?.find((g: any) => g.title === "Caracteristici");
  return car?.controls?.find((c: any) => c.title === title)?.feature?.value;
}

export function hasCharacteristics(a: any): boolean {
  return !!a?.groups?.some((g: any) => g.title === "Caracteristici");
}

export function parseCommon(a: any): { ok: true; fields: CommonFields } | { ok: false; reason: string } {
  const offerType = a.offerType?.value?.translated;
  if (!OFFER_TYPES.includes(offerType)) return { ok: false, reason: "unknown_offer_type" };

  const currency = String(a.price?.value?.unit ?? "").replace("UNIT_", "");
  if (!isCurrency(currency)) return { ok: false, reason: `unknown_currency_${currency}` };
  const priceOriginal = Number(a.price.value.value);

  const cityName = a.city?.value?.translated ?? "";
  const inChisinauCity = cityName === "Chișinău";
  const inChisinauMun = a.region?.value?.translated === "Chișinău mun.";

  return {
    ok: true,
    fields: {
      id_extern: String(a.id),
      title: a.title,
      offer_type: offerType,
      price: toEur(priceOriginal, currency),
      price_original: priceOriginal,
      currency,
      zone: normalizeZone(inChisinauCity ? a.district?.value?.translated : cityName),
      city: inChisinauMun ? "Chișinău" : normalizePlace(cityName),
      street: normalizeStreet(a.street?.value ?? ""),
      houseNumber: normalizeHouseNumber(a.appartment?.value ?? ""),
      images: parseImages(a),
      ...parseMapPoint(a),
      posted_at: typeof a.postedIso === "string" ? a.postedIso : null,
    },
  };
}
