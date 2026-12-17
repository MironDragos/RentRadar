import { slugify } from "./slug";

const DEFAULT_CITY = "chisinau";
const cityQuery = (city: string | null | undefined) => {
  const c = city ? slugify(city) : DEFAULT_CITY;
  return c && c !== DEFAULT_CITY ? c : null;
};

/** Zone page link; zones outside Chișinău carry their city. */
export function zoneHref(zone: string, city: string | null | undefined): string {
  const c = cityQuery(city);
  return `/zone/${slugify(zone)}${c ? `?oras=${c}` : ""}`;
}

/** Search link for one zone, with its city when it isn't Chișinău. */
export function zoneSearchHref(zone: string, city: string | null | undefined): string {
  const c = cityQuery(city);
  return `/cauta?zona=${slugify(zone)}${c ? `&oras=${c}` : ""}`;
}

/** The public Telegram channel and the bot. */
export const TELEGRAM_CHANNEL = "https://t.me/rentradar_md";
export const TELEGRAM_BOT = "https://t.me/RadarChirii_bot";

/**
 * Our Facebook Page "RentRadar Chirii Chișinău". NEXT_PUBLIC_FB_PAGE_URL overrides it
 * (only a plain https facebook.com URL); the API side keeps its copy in src/config/facebook.ts.
 */
export const DEFAULT_FB_PAGE_URL = "https://www.facebook.com/profile.php?id=61597597971491";
const envFbPage = process.env.NEXT_PUBLIC_FB_PAGE_URL?.trim();
export const FB_PAGE_URL =
  envFbPage && /^https:\/\/(www\.|m\.)?facebook\.com\/[^\s<>"']+$/.test(envFbPage) ? envFbPage : DEFAULT_FB_PAGE_URL;
