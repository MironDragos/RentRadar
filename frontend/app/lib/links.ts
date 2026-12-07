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
