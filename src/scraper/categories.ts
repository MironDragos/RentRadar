import { APARTMENT_KINDS, HOUSE_KINDS } from "../types/listing.js";

/** The 999.md list categories we scrape. */
export const CATEGORIES = ["apartments", "houses"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_PATH: Record<Category, string> = {
  apartments: "apartments-and-rooms",
  houses: "house-and-garden",
};

/** Listing kinds each category produces (used to retire only that category). */
export const CATEGORY_KINDS: Record<Category, readonly string[]> = {
  apartments: APARTMENT_KINDS,
  houses: HOUSE_KINDS,
};
