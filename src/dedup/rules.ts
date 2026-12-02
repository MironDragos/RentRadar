import { isHouseKind } from "../types/listing.js";

/**
 * Repost matching rules — the ONE place to tune duplicate detection.
 * Used by the scraper (new ads) and by the cleanup script (existing data).
 */
export const REPOST_RULES = {
  /** The earlier ad must have been seen at most this many days ago. */
  windowDays: 60,
  /** Max difference in m² (ads with a house number). */
  m2Tolerance: 5,
  /** Max price difference, as a share of the earlier ad's EUR price. */
  priceTolerance: 0.2,
};

export type RepostRules = typeof REPOST_RULES;

/** Houses: bigger m² wobble, plus land; same window and price rule. */
export const HOUSE_REPOST_RULES = {
  windowDays: 60,
  m2Tolerance: 10,
  /** Max difference in land area, in ari (only when both ads give it). */
  landTolerance: 0.5,
  priceTolerance: 0.2,
};

export type MatchFields = {
  street: string;
  houseNumber: string;
  zone: string;
  rooms: number | null;
  floor: number | null;
  offerType: string;
  m2: number;
  priceEur: number;
  kind: string;
  landArea: number | null;
  levels: number | null;
};

const DAY_MS = 86_400_000;
const EPS = 1e-9;

/** Equal when both are known; a missing value on either side doesn't block. */
const closeIfKnown = (a: number | null, b: number | null, tolerance: number) =>
  a === null || b === null || Math.abs(a - b) <= tolerance + EPS;

function isHouseMatch(newAd: MatchFields, old: MatchFields): boolean {
  const r = HOUSE_REPOST_RULES;
  if (newAd.kind !== old.kind || newAd.offerType !== old.offerType) return false;
  if (newAd.levels !== null && old.levels !== null && newAd.levels !== old.levels) return false;

  if (newAd.houseNumber !== "") {
    return (
      newAd.street === old.street &&
      newAd.houseNumber === old.houseNumber &&
      Math.abs(newAd.m2 - old.m2) <= r.m2Tolerance + EPS &&
      closeIfKnown(newAd.landArea, old.landArea, r.landTolerance) &&
      Math.abs(newAd.priceEur - old.priceEur) <= old.priceEur * r.priceTolerance + EPS
    );
  }
  return (
    old.houseNumber === "" &&
    newAd.zone === old.zone &&
    newAd.m2 === old.m2 &&
    newAd.landArea === old.landArea &&
    newAd.priceEur === old.priceEur
  );
}

/**
 * True if `newAd` looks like a repost of `old`: the earlier ad stopped being
 * seen before the new one appeared, within the window, and the flat matches.
 */
export function isRepostMatch(
  newAd: MatchFields,
  old: MatchFields & { lastSeen: Date },
  now: Date,
  rules: RepostRules = REPOST_RULES,
): boolean {
  // Whole days between the earlier ad's last sighting and the new ad (rounded,
  // so daylight-saving shifts don't matter).
  const ageDays = Math.round((now.getTime() - old.lastSeen.getTime()) / DAY_MS);
  // Seen on the same day the new ad appeared: both are online at once, so it's
  // a parallel listing (another agency, or an identical flat), not a repost.
  if (ageDays < 1) return false;
  if (ageDays > rules.windowDays) return false;

  // Houses have their own rules; a house never matches an apartment.
  if (isHouseKind(newAd.kind) || isHouseKind(old.kind)) return isHouseMatch(newAd, old);

  if (
    newAd.rooms !== old.rooms ||
    newAd.floor !== old.floor ||
    newAd.offerType !== old.offerType
  ) {
    return false;
  }

  if (newAd.houseNumber !== "") {
    return (
      newAd.street === old.street &&
      newAd.houseNumber === old.houseNumber &&
      Math.abs(newAd.m2 - old.m2) <= rules.m2Tolerance + EPS &&
      Math.abs(newAd.priceEur - old.priceEur) <= old.priceEur * rules.priceTolerance + EPS
    );
  }

  // No house number: only exact matches are safe enough.
  return (
    old.houseNumber === "" &&
    newAd.zone === old.zone &&
    newAd.m2 === old.m2 &&
    newAd.priceEur === old.priceEur
  );
}
