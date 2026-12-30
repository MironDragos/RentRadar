// Typed text → a prefilled "Caută acum": "2 camere Botanica 400", "снять двушку на Ботанике
// до 450 евро". Reads the service, rooms, sectors and an "up to" price; anything the text
// doesn't say stays "any". Text with none of these is not a search (null).
import { toEur, type Currency } from "../config/currency.js";
import { AMOUNT_RANGE } from "./budget.js";
import { STUDIO, ZONES, type Build, type SearchState, type Svc } from "./search.js";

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

/** "bloc nou", "construcție nouă", "новострой"; the plain "новый дом" is left out: it may be a house to buy. */
const NEW_BUILD = "(?:bloc\\w* nou|constructi\\w* no[iu]|новостро|нов\\S+ фонд|новом доме)";
const OLD_BUILD = "(?:bloc\\w* vech|constructi\\w* vech|fond\\w* (?:vech|secundar)|вторичк|стар\\S+ фонд|старом доме)";
const NOT = "(?:fara|nu|exclus|без|не|кроме)\\s+(?:in\\s+|в\\s+)?";
const re = (body: string) => new RegExp(START + body);
const NOT_NEW = re(NOT + NEW_BUILD);
const NOT_OLD = re(NOT + OLD_BUILD);
const IS_NEW = re(NEW_BUILD);
const IS_OLD = re(OLD_BUILD);
/** "bloc nou sau vechi", "bloc vechi/nou": both are fine. */
const EITHER = /(nou\w*\s*(sau|ori|si|\/)\s*vech|vech\w*\s*(sau|ori|si|\/)\s*no[iu])/;

/** The kind of building a (normalized) text asks for; "fără bloc vechi" means a new one. */
function readBuild(s: string): Build | undefined {
  if (NOT_OLD.test(s)) return "n";
  if (NOT_NEW.test(s)) return "o";
  const isNew = IS_NEW.test(s);
  if (EITHER.test(s) || isNew === IS_OLD.test(s)) return undefined;
  return isNew ? "n" : "o";
}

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

/** "1.200.000", "45 000", "400", with "k" / "mii" / "тыс" for thousands. */
const NUM = "(\\d{1,3}(?:[ .\u00a0]\\d{3})+|\\d+)\\s*(k\\b|mii|тыс\\w*)?";
const toNum = (n: string, k?: string) => Number(n.replace(/[ .\u00a0]/g, "")) * (k ? 1000 : 1);

/** Lei or dollars in the text; euro otherwise (what most people mean, and what we store). */
function currencyOf(s: string): Currency {
  if (/(?<![a-zа-я])(lei|leu|mdl|лей|лея)(?![a-zа-я])/.test(s)) return "MDL";
  if (/\$|(?<![a-zа-я])(usd|dolari|dolar|доллар\w*|долл)/.test(s)) return "USD";
  return "EUR";
}

/** Words before a number that make it a lower bound: "de la 300", "peste 300", "от 300", "больше 300". */
const FROM = new RegExp(`${START}(de la|peste|minim|minimum|incepand de la|от|больше|свыше|не меньше|не дешевле)\\s*$`);

/**
 * The price a text asks for, in €: "până la 400" (max), "de la 400" (min), "300-400",
 * "între 300 și 400", "de la 300 la 400", "от 300 до 450" (both). Lei and $ are converted.
 */
export function readPrice(s: string): { min?: number; max?: number } {
  const nums = [...s.matchAll(new RegExp(NUM, "g"))];
  if (!nums.length) return {};
  const cur = currencyOf(s);
  const eur = (m: RegExpMatchArray) => Math.round(toEur(toNum(m[1]!, m[2]), cur));
  const [a, b] = nums;
  if (b) {
    // Two numbers joined by "-", "–", "si"/"și", "la", "pana la", "до": a range.
    const between = s.slice(a!.index! + a![0].length, b.index!);
    if (/^\s*(-|–|—|si|и|la|pana la|до|по)\s*$/.test(between)) {
      const [lo, hi] = [eur(a!), eur(b)].sort((x, y) => x - y);
      return { min: lo, max: hi };
    }
  }
  return FROM.test(s.slice(0, a!.index!)) ? { min: eur(a!) } : { max: eur(a!) };
}

export function ownerIntent(text: string): boolean {
  return OWNER.test(norm(text));
}

export function searchFromText(text: string): SearchState | null {
  return readSearch(text)?.state ?? null;
}

/**
 * The search a text asks for. full: it says what kind of offer (a service word, or a
 * price that tells rent from sale) and at least one filter, so the offers can be shown at once.
 * The building alone doesn't count: full also decides which Facebook comments get an answer.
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

  const price = readPrice(s);
  const amount = price.max ?? price.min ?? null;

  const house = HOUSE.test(s);
  const buy = BUY.test(s);
  const svc: Svc | null = DAILY.test(s) ? "d" : house && !RENT.test(s) ? "h" : buy ? "s" : RENT.test(s) ? "r" : null;
  const build = readBuild(s);
  if (!svc && !rooms && !zones && !build && amount === null) return null;
  // No service word: a sale-sized price means buying a flat, otherwise monthly rent.
  const service: Svc = svc ?? (amount !== null && amount >= AMOUNT_RANGE.s[0] ? "s" : "r");

  const [lo, hi] = AMOUNT_RANGE[service];
  const ok = (n: number | undefined): n is number => n !== undefined && n >= lo && n <= hi;
  const fits = ok(price.max) || ok(price.min);
  const state: SearchState = {
    svc: service,
    zones,
    rooms: service === "h" ? 0 : rooms,
    price: 0,
    amount: ok(price.max) ? price.max : undefined,
    ...(ok(price.min) ? { min: price.min } : {}),
    page: 0,
    ...(build && service !== "h" ? { build } : {}),
  };
  const filters = !!(zones || state.rooms || state.amount || state.min);
  return { state, full: (svc !== null || fits) && filters };
}
