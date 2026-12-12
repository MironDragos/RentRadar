import type { Listing } from "../types/listing.js";
import {
  characteristic, hasCharacteristics, MAX_MONTHLY_RENT_PER_M2, MIN_DAILY_RENT, parseCommon, type CommonFields,
} from "./parseCommon.js";
import { parseHouse } from "./parseHouse.js";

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


/** 999.md "Compartimentare" (feature 246) option "Garsonieră" / "Гостинка". */
const STUDIO_LAYOUT = 946;

/**
 * "Compartimentare: Garsonieră": 999.md has no studio value for "Număr de camere" (studios are
 * posted as "Apartament cu 1 cameră"); this optional field says it. Only a 1-room apartment
 * can be a studio: on a bigger flat the label is a mistake. Stored as rooms 0.
 */
function hasStudioLayout(a: any, rooms: { rooms: number; kind: string }): boolean {
  if (rooms.kind !== "apartment" || rooms.rooms !== 1) return false;
  const layout = characteristic(a, "Compartimentare");
  return layout?.value === STUDIO_LAYOUT || /garsonier|гостинк/i.test(String(layout?.translated ?? ""));
}

/** Words for a studio in a description (RO and RU). "студи" + ending, so "студент" doesn't count. */
export const STUDIO_WORDS = /garsonier|tip studio|(?<![\p{L}])studio(?![\p{L}])|гостинк|студи[яюиейё]/iu;

/** The ad's description, every language it has, as one string. */
export function description(a: any): string {
  const v = a?.body?.value;
  if (typeof v === "string") return v;
  if (v && typeof v === "object") return Object.values(v).filter((x) => typeof x === "string").join("\n");
  return "";
}

/**
 * A garsonieră: a 1-room flat (or a single room, "O cameră") with the studio layout, or whose
 * description calls it a studio. Bigger flats never are: a "studio" there is a kitchen-living room.
 */
export function isStudio(a: any, rooms: { rooms: number; kind: string }): boolean {
  if (rooms.rooms !== 1) return false;
  return hasStudioLayout(a, rooms) || STUDIO_WORDS.test(description(a));
}

function parseRooms(text: string): { rooms: number; kind: "apartment" | "room" } | null {
  if (/^o cameră/i.test(text.trim())) return { rooms: 1, kind: "room" };
  const m = text.match(/\d+/);
  return m ? { rooms: Number(m[0]), kind: "apartment" } : null;
}

function parseFloor(text: string): number {
  const m = String(text).match(/\d+/);
  return m ? Number(m[0]) : 0; // "Parter", "Demisol" → 0
}

/** Same rules as public.junk_price() (024_junk_prices.sql), which retires stored rows. */
export function failsSanityCheck(offerType: string, price: number, m2: number): boolean {
  return (
    m2 < 10 ||
    m2 > 500 ||
    (offerType === "De închiriat lunar" && (price > 15000 || price < 50 || price / m2 > MAX_MONTHLY_RENT_PER_M2)) ||
    (offerType === "De închiriat pe zi" && (price > 400 || price < MIN_DAILY_RENT)) ||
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

function parseTotalFloors(ctl: any): number | null {
  const n = Number(String(ctl?.translated ?? "").match(/\d+/)?.[0]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseOrFail(a: any): ParseResult {
  if (!a || typeof a !== "object") return { ok: false, reason: "no_adview" };
  if (!hasCharacteristics(a)) return { ok: false, reason: "no_characteristics" };
  // Only house ads have a "Tip" (Casă / Duplex / Townhouse) control.
  if (characteristic(a, "Tip")) return parseHouse(a);

  const surface = characteristic(a, "Suprafață totală");
  const floor = characteristic(a, "Etaj");
  const roomsCtl = characteristic(a, "Număr de camere");
  const fond = characteristic(a, "Fond locativ");
  if (!surface) return { ok: false, reason: "missing_surface" };
  if (!floor) return { ok: false, reason: "missing_floor" };
  if (!roomsCtl) return { ok: false, reason: "missing_rooms" };
  if (!fond) return { ok: false, reason: "missing_housing_type" };

  const rooms = parseRooms(roomsCtl.translated ?? "");
  if (!rooms) return { ok: false, reason: "unknown_rooms" };

  const common = parseCommon(a);
  if (common.ok === false) return common as { ok: false; reason: string };
  const f = (common as { fields: CommonFields }).fields;
  const m2 = Number(surface.value);

  if (failsSanityCheck(f.offer_type, f.price, m2)) return { ok: false, reason: "sanity_check" };

  return {
    ok: true,
    listing: {
      ...f,
      m2,
      rooms: hasStudioLayout(a, rooms) ? 0 : rooms.rooms,
      studio: isStudio(a, rooms),
      floor: parseFloor(floor.translated),
      land_area: null,
      levels: null,
      total_floors: parseTotalFloors(characteristic(a, "Număr de etaje")),
      housing_type: fond.translated,
      property_kind: rooms.kind,
    },
  };
}
