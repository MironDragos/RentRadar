import type { Listing } from "../types/listing.js";
import { characteristic, MIN_DAILY_RENT, parseCommon } from "./parseCommon.js";

/** Land above this many "ari" was almost certainly entered in m². */
export const LAND_M2_THRESHOLD = 500;

const HOUSE_TYPES: Record<string, Listing["property_kind"]> = {
  Casă: "house",
  Duplex: "duplex",
  Townhouse: "townhouse",
};

export function normalizeLand(value: number): number {
  return value > LAND_M2_THRESHOLD ? Math.round((value / 100) * 100) / 100 : value;
}

function failsHouseSanityCheck(offerType: string, price: number, m2: number, land: number | null): boolean {
  return (
    m2 < 20 || m2 > 2000 ||
    (land !== null && !(land >= 0 && land <= 500)) ||
    (offerType === "Vând" && (price < 10000 || price > 5000000 || price / m2 < 100 || price / m2 > 10000)) ||
    (offerType === "De închiriat lunar" && (price < 100 || price > 20000)) ||
    (offerType === "De închiriat pe zi" && (price < MIN_DAILY_RENT || price > 2000))
  );
}

/** Parses a house ad (Caracteristici has a "Tip" control). Callers catch throws. */
export function parseHouse(a: any): { ok: true; listing: Listing } | { ok: false; reason: string } {
  const kind = HOUSE_TYPES[characteristic(a, "Tip")?.translated ?? ""];
  if (!kind) return { ok: false, reason: "unknown_house_type" };

  const surface = characteristic(a, "Suprafața totală");
  if (!surface) return { ok: false, reason: "missing_surface" };
  const m2 = Number(surface.value);
  if (!Number.isFinite(m2)) return { ok: false, reason: "missing_surface" };

  const landRaw = characteristic(a, "Suprafața terenului");
  const land = landRaw?.value != null ? normalizeLand(Number(landRaw.value)) : null;
  const levelsMatch = String(characteristic(a, "Nivele")?.translated ?? "").match(/\d+/);
  const levels = levelsMatch ? Number(levelsMatch[0]) : null;

  const common = parseCommon(a);
  if (common.ok === false) return common as { ok: false; reason: string };
  const f = (common as { fields: any }).fields;

  if (failsHouseSanityCheck(f.offer_type, f.price, m2, land)) return { ok: false, reason: "sanity_check" };

  return {
    ok: true,
    listing: {
      ...f,
      m2,
      rooms: null,
      floor: null,
      land_area: land,
      levels,
      total_floors: null,
      housing_type: null,
      property_kind: kind,
    },
  };
}
