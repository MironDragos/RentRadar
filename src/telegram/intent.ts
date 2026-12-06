// Typed text → a prefilled "Caută acum": "2 camere Botanica 400", "снять двушку на Ботанике
// до 450 евро". Reads the service, rooms, sectors and an "up to" price; anything the text
// doesn't say stays "any". Text with none of these is not a search (null).
import { AMOUNT_RANGE } from "./budget.js";
import { STUDIO, ZONES, type SearchState, type Svc } from "./search.js";

/** Lowercase, Romanian diacritics off (ă â î ș ț), "ё" as "е". */
const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-̧̦̂̆]/g, "").normalize("NFC").replace(/ё/g, "е");

/** Not inside a longer word (works for Cyrillic too, unlike \b). */
const START = "(?<![a-zа-я])";

/** Sector names as people write them. Telecentru is matched (and taken out) before Centru. */
const ZONE_WORDS: readonly (readonly [string, RegExp])[] = [
  ["Telecentru", new RegExp(`${START}(telecentr|телецентр)`)],
  ["Centru", new RegExp(`${START}(centr|центр)`)],
  ["Botanica", new RegExp(`${START}(botanic|ботаник)`)],
  ["Buiucani", new RegExp(`${START}(buiucan|буюкан)`)],
  ["Râșcani", new RegExp(`${START}(r[ia]scan|рышкан)`)], // Râșcani, Rîșcani, Riscani
  ["Ciocana", new RegExp(`${START}(ciocan|чекан)`)],
  ["Poșta Veche", new RegExp(`${START}(posta veche|почт)`)],
];

const ROOM_WORDS: readonly (readonly [number, RegExp])[] = [
  [STUDIO, new RegExp(`${START}(garsonier|гостинк|студи)`)],
  [1, new RegExp(`${START}(o camera|o odaie|однушк|однокомнат|одна комнат|одну комнат)`)],
  [2, new RegExp(`${START}(doua camere|двушк|двухкомнат|две комнат)`)],
  [3, new RegExp(`${START}(trei camere|трешк|трехкомнат|три комнат)`)],
];

const DAILY = new RegExp(`${START}(pe zi|zilnic|посуточ|на сутки|сутк)`);
const HOUSE = new RegExp(`${START}(casa|case|дом|дома|коттедж)(?![a-zа-я])`);
const BUY = new RegExp(`${START}(cumpar|vand|vanzare|купить|куплю|покупк|продаж)`);
const RENT = new RegExp(`${START}(chiri|inchiri|arend|снять|сниму|сдам|аренд)`);

/**
 * An owner, not a searcher: "dau în chirie", "vreau să vând", "cât să cer", "apartamentul meu",
 * "сдаю", "сдать", "сдам", "продаю", "продать", "сколько просить", "моя квартира".
 */
const OWNER = new RegExp(
  `${START}(dau in chirie|vreau sa vand|cat sa cer|apartamentul meu|сдаю|сдать|сдам|продаю|продать|сколько просить|моя квартира)`,
);

export function ownerIntent(text: string): boolean {
  return OWNER.test(norm(text));
}

export function searchFromText(text: string): SearchState | null {
  return readSearch(text)?.state ?? null;
}

/**
 * The search a text asks for. full: it says what kind of offer (a service word, or a
 * price that tells rent from sale) and at least one filter, so the offers can be shown at once.
 */
export function readSearch(text: string): { state: SearchState; full: boolean } | null {
  let s = norm(text);

  // Rooms first, and take them out, so "2 camere" is not read as a price.
  let rooms = 0;
  const roomsNum = /(\d)\s*-?\s*(?:camer\w*|cam\b|odai\w*|комн\w*|к\b|х?комнатн\w*)/.exec(s);
  if (roomsNum) {
    rooms = Math.min(Number(roomsNum[1]), 4);
    s = s.replace(roomsNum[0], " ");
  } else {
    for (const [n, re] of ROOM_WORDS) if (re.test(s)) { rooms = n; break; }
  }
  // Sizes are not prices.
  s = s.replace(/\d+[.,]?\d*\s*(m2|m²|mp|кв\.?\s*м\w*|м2|м²|metri)/g, " ");

  let zones = 0;
  for (const [name, re] of ZONE_WORDS) {
    const m = re.exec(s);
    if (!m) continue;
    zones |= 1 << ZONES.indexOf(name as (typeof ZONES)[number]);
    s = s.replace(m[0], " "); // "telecentru" must not count as "centru" too
  }

  const num = /(\d{1,3}(?:[ . ]\d{3})+|\d+)\s*(k\b|mii|тыс\w*)?/.exec(s);
  const amount = num ? Number(num[1]!.replace(/[ . ]/g, "")) * (num[2] ? 1000 : 1) : null;

  const house = HOUSE.test(s);
  const buy = BUY.test(s);
  const svc: Svc | null = DAILY.test(s) ? "d" : house && !RENT.test(s) ? "h" : buy ? "s" : RENT.test(s) ? "r" : null;
  if (!svc && !rooms && !zones && amount === null) return null;
  // No service word: a sale-sized price means buying a flat, otherwise monthly rent.
  const service: Svc = svc ?? (amount !== null && amount >= AMOUNT_RANGE.s[0] ? "s" : "r");

  const [min, max] = AMOUNT_RANGE[service];
  const fits = amount !== null && amount >= min && amount <= max;
  const state: SearchState = {
    svc: service,
    zones,
    rooms: service === "h" ? 0 : rooms,
    price: 0,
    amount: fits ? amount : undefined,
    page: 0,
  };
  const filters = !!(zones || state.rooms || state.amount);
  return { state, full: (svc !== null || fits) && filters };
}
