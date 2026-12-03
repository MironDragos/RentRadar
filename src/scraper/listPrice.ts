import type { Currency } from "../config/currency.js";

/** The price shown on a list-page card, in the ad's own currency. */
export type CardPrice = { amount: number; currency: Currency };

/** One ad as seen on a list page. `price` is null when the card shows none we can read. */
export type ListedAd = { link: string; price: CardPrice | null };

const SYMBOLS: Record<string, Currency> = { "€": "EUR", $: "USD", MDL: "MDL", lei: "MDL" };

// "44 000 €", "955 000 MDL", "100 $". A trailing "/" is the per-m² price ("1 000 €/m²").
const PRICE = /(\d[\d\s  ]*)\s*(€|\$|MDL|lei)(?!\s*\/)/;

/** Reads the ad's price from a card's text; null if it shows none. */
export function parseCardPrice(text: string): CardPrice | null {
  const m = PRICE.exec(text);
  if (!m) return null;
  const amount = Number(m[1]!.replace(/[\s  ]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, currency: SYMBOLS[m[2]!]! };
}
