// The "new alert" menu. Its state lives in the buttons' callback data, not in
// memory, so the bot works the same on a laptop (polling) and on Vercel
// (webhook, where every update may hit a fresh process).
//
// Callback data for the menu: "w" + one field per answered step, ":"-separated:
//   w                     -> ask offer
//   w:s                   -> offer chosen, ask zone
//   w:s:bo                -> zone chosen, ask rooms
//   w:s:bo:2              -> rooms chosen, ask max price
//   w:s:bo:2:75000        -> complete: save the alert
// Telegram allows at most 64 bytes of callback data; this stays under 25.

export const OFFERS = {
  s: { value: "Vând", label: "Cumpăr" },
  r: { value: "De închiriat lunar", label: "Închiriez (lunar)" },
} as const;
export type OfferCode = keyof typeof OFFERS;

/** Chișinău zones, with the exact spelling stored in listing.zone. "al" = all. */
export const ZONES = {
  al: { value: null, label: "Tot Chișinăul" },
  ce: { value: "Centru", label: "Centru" },
  bo: { value: "Botanica", label: "Botanica" },
  bu: { value: "Buiucani", label: "Buiucani" },
  ra: { value: "Râșcani", label: "Râșcani" },
  ci: { value: "Ciocana", label: "Ciocana" },
  te: { value: "Telecentru", label: "Telecentru" },
  pv: { value: "Poșta Veche", label: "Poșta Veche" },
} as const;
export type ZoneCode = keyof typeof ZONES;

/** 0 = any number of rooms, 4 = four or more. */
export const ROOMS = [1, 2, 3, 4, 0] as const;

/** Max price buttons, in EUR. 0 = no limit. */
export const MAX_PRICES: Record<OfferCode, readonly number[]> = {
  s: [50000, 75000, 100000, 150000, 0],
  r: [300, 400, 500, 700, 0],
};

export type AlertChoice = {
  offer: OfferCode;
  zone: ZoneCode;
  rooms: number;
  maxPrice: number;
};

/** What the menu should show next, read from a button's callback data. */
export type MenuStep =
  | { step: "offer" }
  | { step: "zone"; offer: OfferCode }
  | { step: "rooms"; offer: OfferCode; zone: ZoneCode }
  | { step: "price"; offer: OfferCode; zone: ZoneCode; rooms: number }
  | { step: "done"; choice: AlertChoice };

const isOffer = (s: string | undefined): s is OfferCode => !!s && s in OFFERS;
const isZone = (s: string | undefined): s is ZoneCode => !!s && s in ZONES;
const isRooms = (n: number) => (ROOMS as readonly number[]).includes(n);

/** Reads menu callback data. Returns null for anything that isn't a valid menu step. */
export function parseMenu(data: string): MenuStep | null {
  const [head, offer, zone, roomsRaw, priceRaw, ...extra] = data.split(":");
  if (head !== "w" || extra.length) return null;
  if (offer === undefined) return { step: "offer" };
  if (!isOffer(offer)) return null;
  if (zone === undefined) return { step: "zone", offer };
  if (!isZone(zone)) return null;
  if (roomsRaw === undefined) return { step: "rooms", offer, zone };
  const rooms = Number(roomsRaw);
  if (!isRooms(rooms)) return null;
  if (priceRaw === undefined) return { step: "price", offer, zone, rooms };
  const maxPrice = Number(priceRaw);
  if (!MAX_PRICES[offer].includes(maxPrice)) return null;
  return { step: "done", choice: { offer, zone, rooms, maxPrice } };
}

/** The alert as it is stored in tg_alert (NULL = any). */
export function toAlertRow(c: AlertChoice) {
  return {
    offer_type: OFFERS[c.offer].value,
    zone: ZONES[c.zone].value,
    rooms: c.rooms === 0 ? null : c.rooms,
    max_price: c.maxPrice === 0 ? null : c.maxPrice,
  };
}
