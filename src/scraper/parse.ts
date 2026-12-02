import type { Listing } from "../types/listing.js";
import { isCurrency, toEur } from "../config/currency.js";
import { normalizeHouseNumber, normalizeStreet } from "./normalize.js";

/**
 * Finds the `adView` JSON that 999.md embeds in a listing page and parses it.
 * Returns null when the page has no adView (removed ad, error page, …).
 */
export function extractAdView(html: string): unknown | null {
  const startJSON = html.indexOf("adView");
  if (startJSON === -1) return null;
  const rest = html.substring(startJSON);
  let endJSON = -1;
  let depth = 0;
  for (let i = 9; i < rest.length; i++) {
    if (rest[i] === "{") depth++;
    else if (rest[i] === "}") depth--;
    if (depth === 0) {
      endJSON = i + startJSON;
      break;
    }
  }
  if (endJSON === -1) return null;
  try {
    const escaped = html.substring(startJSON + 9, endJSON + 1);
    return JSON.parse(JSON.parse(`"${escaped}"`));
  } catch {
    return null;
  }
}

export type ParseResult =
  | { ok: true; listing: Listing }
  | { ok: false; reason: string };

const OFFER_TYPES = ["Vând", "De închiriat lunar", "De închiriat pe zi"];

function parseRooms(text: string): { rooms: number; kind: "apartment" | "room" } | null {
  if (/^o cameră/i.test(text.trim())) return { rooms: 1, kind: "room" };
  const m = text.match(/\d+/);
  return m ? { rooms: Number(m[0]), kind: "apartment" } : null;
}

function parseFloor(text: string): number {
  const m = String(text).match(/\d+/);
  return m ? Number(m[0]) : 0; // "Parter", "Demisol" → 0
}

function failsSanityCheck(offerType: string, price: number, m2: number): boolean {
  return (
    m2 < 10 ||
    m2 > 500 ||
    (offerType === "De închiriat lunar" && (price > 15000 || price < 50)) ||
    (offerType === "De închiriat pe zi" && (price > 400 || price < 5)) ||
    (offerType === "Vând" && (price > 1000000 || price < 10000)) ||
    (offerType === "Vând" && (price / m2 < 600 || price / m2 > 6000))
  );
}

/** Turns a 999.md adView object into a Listing. Never throws. */
export function parseAdView(adView: any): ParseResult {
  try {
    return parseOrFail(adView);
  } catch (err: any) {
    return { ok: false, reason: `parse_error: ${err?.message ?? err}` };
  }
}

function parseOrFail(a: any): ParseResult {
  if (!a || typeof a !== "object") return { ok: false, reason: "no_adview" };

  const car = a.groups?.find((g: any) => g.title === "Caracteristici");
  if (!car) return { ok: false, reason: "no_characteristics" };
  const control = (title: string) =>
    car.controls?.find((c: any) => c.title === title)?.feature?.value;

  const surface = control("Suprafață totală");
  const floor = control("Etaj");
  const roomsCtl = control("Număr de camere");
  const fond = control("Fond locativ");
  if (!surface) return { ok: false, reason: "missing_surface" };
  if (!floor) return { ok: false, reason: "missing_floor" };
  if (!roomsCtl) return { ok: false, reason: "missing_rooms" };
  if (!fond) return { ok: false, reason: "missing_housing_type" };

  const rooms = parseRooms(roomsCtl.translated ?? "");
  if (!rooms) return { ok: false, reason: "unknown_rooms" };

  const offerType = a.offerType?.value?.translated;
  if (!OFFER_TYPES.includes(offerType)) return { ok: false, reason: "unknown_offer_type" };

  const currency = String(a.price?.value?.unit ?? "").replace("UNIT_", "");
  if (!isCurrency(currency)) return { ok: false, reason: `unknown_currency_${currency}` };
  const priceOriginal = Number(a.price.value.value);
  const price = toEur(priceOriginal, currency);
  const m2 = Number(surface.value);

  if (failsSanityCheck(offerType, price, m2)) return { ok: false, reason: "sanity_check" };

  const cityName = a.city?.value?.translated ?? "";
  const inChisinauCity = cityName === "Chișinău";
  const inChisinauMun = a.region?.value?.translated === "Chișinău mun.";

  return {
    ok: true,
    listing: {
      id_extern: String(a.id),
      offer_type: offerType,
      title: a.title,
      price,
      price_original: priceOriginal,
      currency,
      zone: inChisinauCity ? a.district?.value?.translated : cityName,
      city: inChisinauMun ? "Chișinău" : cityName,
      street: normalizeStreet(a.street?.value ?? ""),
      houseNumber: normalizeHouseNumber(a.appartment?.value ?? ""),
      m2,
      rooms: rooms.rooms,
      floor: parseFloor(floor.translated),
      housing_type: fond.translated,
      property_kind: rooms.kind,
    },
  };
}
