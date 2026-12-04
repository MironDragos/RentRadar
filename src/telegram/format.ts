// Text the bot sends. Messages use Telegram's HTML mode, so every value that
// comes from a listing goes through esc().

export const SITE_URL = (process.env.SITE_URL ?? "https://rent-radar-front.vercel.app").replace(/\/$/, "");
const PHOTO_BASE = "https://i.simpalsmedia.com/999.md/BoardImages/900x900";

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 65000 -> "65 000" */
export const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

const roomsLabel = (rooms: number) => (rooms === 1 ? "1 cameră" : `${rooms} camere`);

/** One saved alert, in one line: "Cumpăr · Botanica · 2 camere · până la 75 000 €" */
export function describeAlert(a: {
  offer_type: string;
  zone: string | null;
  rooms: number | null;
  max_price: number | string | null;
}): string {
  const rent = a.offer_type !== "Vând";
  const parts = [
    rent ? "Chirie" : "Cumpărare",
    a.zone ?? "tot Chișinăul",
    a.rooms === null ? "oricâte camere" : a.rooms >= 4 ? "4+ camere" : roomsLabel(a.rooms),
    a.max_price === null ? "orice preț" : `până la ${num(Number(a.max_price))} €${rent ? "/lună" : ""}`,
  ];
  return parts.join(" · ");
}

/** The listing_card fields an alert message needs. */
export type AlertListing = {
  id: number;
  offer_type: string;
  property_kind: string;
  zone: string | null;
  rooms: number | null;
  floor: number | null;
  total_floors: number | null;
  m2: number | string;
  price: number | string;
  sim_median: number | string | null;
  sim_diff_pct: number | string | null;
  link: string;
  images: string[] | null;
  /** How much the price dropped in the last 2 days, in EUR (null when it didn't). */
  recent_drop?: number | string | null;
  /** Same value for every copy of the same flat's ad (see OFFER_KEY in repo.ts). */
  offer_key?: string | null;
};

export function listingHeadline(l: AlertListing): string {
  const what =
    l.property_kind === "room"
      ? "Cameră"
      : l.rooms
        ? `Apartament cu ${roomsLabel(l.rooms)}`
        : "Apartament";
  return l.zone ? `${what}, ${l.zone}` : what;
}

/** Caption for one listing (fits Telegram's 1024-character photo caption limit). */
export function listingText(l: AlertListing): string {
  const rent = l.offer_type !== "Vând";
  const price = Number(l.price);
  const m2 = Number(l.m2);
  const floor =
    l.floor !== null ? ` · etaj ${l.floor}${l.total_floors ? `/${l.total_floors}` : ""}` : "";

  const lines = [`<b>${esc(listingHeadline(l))}</b>`, `${num(m2)} m²${floor}`];
  lines.push(
    rent
      ? `<b>${num(price)} €/lună</b>`
      : `<b>${num(price)} €</b> · ${num(price / m2)} €/m²`,
  );
  // Sent because it just got cheaper: say so, otherwise it looks like an old ad sent twice.
  const drop = Number(l.recent_drop ?? 0);
  if (drop > 0) {
    lines.push(`Ieftinit cu ${num(drop)} €${rent ? "/lună" : ""} (era ${num(price + drop)} €${rent ? "/lună" : ""})`);
  }
  if (l.sim_diff_pct !== null && l.sim_median !== null) {
    const diff = Math.abs(Number(l.sim_diff_pct)).toFixed(0);
    const median = rent ? `${num(Number(l.sim_median))} €/lună` : `${num(Number(l.sim_median))} €/m²`;
    lines.push(`Cu ${diff}% sub anunțurile asemănătoare (median ${median})`);
  }
  return lines.join("\n");
}

export const listingUrl = (id: number) => `${SITE_URL}/anunt/${id}`;

/** Cover photo URL, or null when the listing has none we can use. */
export function coverPhoto(l: AlertListing): string | null {
  const file = l.images?.[0];
  return file && /^[\w-]+\.(jpe?g|png|webp)$/i.test(file) ? `${PHOTO_BASE}/${file}` : null;
}
