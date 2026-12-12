/** How a listing is put into words, in Romanian or Russian. */
import { fmt, plural, type Dict, type Lang } from "./i18n";
import { num } from "./format";

const HOUSES = new Set(["house", "duplex", "townhouse"]);
export const isHouse = (kind: string) => HOUSES.has(kind);

/** Sector and suburb names in Russian; other places stay as written in the ad. */
const RU_ZONES: Record<string, string> = {
  Centru: "Центр", Botanica: "Ботаника", "Râșcani": "Рышкань", Buiucani: "Буюкань", Ciocana: "Чокана",
  Telecentru: "Телецентр", "Poșta Veche": "Пошта Веке", "Durlești": "Дурлешты", Sculeni: "Скулень",
  Codru: "Кодру", Dumbrava: "Думбрава", Cricova: "Крикова", "Stăuceni": "Стэучень", "Ghidighici": "Гидигич",
  "Trușeni": "Трушень", "Băcioi": "Бачой", Bubuieci: "Бубуечь", "Sîngera": "Сынджера", "Vatra": "Ватра",
  "Colonița": "Колоница", "Tohatin": "Тохатин", "Grătiești": "Грэтиешть",
};
export const zoneName = (lang: Lang, zone: string | null | undefined): string =>
  !zone ? "" : lang === "ru" ? RU_ZONES[zone] ?? zone : zone;

export type Offer = "Vând" | "De închiriat lunar" | "De închiriat pe zi" | string;
export const isSale = (offer: Offer) => offer === "Vând";

/** "/lună", "/noapte" or "" (sales). */
export function per(t: Dict, offer: Offer): string {
  return offer === "De închiriat lunar" ? t.common.perMonth : offer === "De închiriat pe zi" ? t.common.perNight : "";
}

export function roomsLabel(lang: Lang, t: Dict, rooms: number | null | undefined, studio?: boolean | null): string {
  if (rooms === 0 || studio) return t.common.studio;
  if (!rooms) return t.common.kind.apartment;
  return `${rooms} ${plural(lang, rooms, t.common.rooms)}`;
}

type Facts = {
  property_kind: string; rooms?: number | null; studio?: boolean | null; m2?: number | null; land_area?: number | null;
  zone?: string | null; street?: string | null;
};

const kindWord = (t: Dict, kind: string) =>
  (t.common.kind as Record<string, string>)[kind] ?? t.common.kind.apartment;
const ari = (n: number) => String(Number(n)).replace(".", ",");

/** "2 camere · 65 m²" or "Casă · 130 m² · teren 6 ari". */
export function facts(lang: Lang, t: Dict, x: Facts): string {
  const m2 = x.m2 ? `${num(x.m2)} m²` : "";
  if (isHouse(x.property_kind)) {
    return [kindWord(t, x.property_kind), m2, x.land_area ? fmt(t.common.land, { n: ari(x.land_area) }) : ""].filter(Boolean).join(" · ");
  }
  if (x.property_kind === "room" && !x.studio) return [t.common.kind.room, m2].filter(Boolean).join(" · ");
  return [roomsLabel(lang, t, x.rooms, x.studio), m2].filter(Boolean).join(" · ");
}

/** "Apartament, 2 camere, 65 m²" (headings and page titles). */
export function title(lang: Lang, t: Dict, x: Facts): string {
  if (isHouse(x.property_kind) || x.property_kind === "room") return facts(lang, t, x).replaceAll(" · ", ", ");
  const rooms = x.rooms === 0 || x.studio ? t.common.studio : x.rooms ? `${x.rooms} ${plural(lang, x.rooms, t.common.rooms)}` : "";
  return [t.common.kind.apartment, rooms, x.m2 ? `${num(x.m2)} m²` : ""].filter(Boolean).join(", ");
}

/** "Botanica, str. Dacia" with a tidy street name. */
export function place(lang: Lang, t: Dict, x: { zone?: string | null; street?: string | null; city?: string | null }): string {
  const street = x.street ? fmt(t.common.street, { s: x.street.replace(/(^|[\s\-.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) }) : "";
  const city = x.city && x.city !== "Chișinău" && x.city !== x.zone ? x.city : "";
  return [zoneName(lang, x.zone), city, street].filter(Boolean).join(", ");
}

const parseDay = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y!, m! - 1, d!);
};

/** "12 sep" (with the year when it isn't this year). */
export function shortDate(t: Dict, iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const d = parseDay(iso);
  if (Number.isNaN(d.getTime())) return "";
  const base = `${d.getDate()} ${t.common.months[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** Whole days from a date to today (0 for today). */
export function daysSince(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null;
  const d = parseDay(iso);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - d.getTime()) / 86_400_000));
}

/** "azi", "ieri", "acum 4 zile", then a short date. */
export function relDate(t: Dict, iso: string | null | undefined, now = new Date()): string {
  const days = daysSince(iso, now);
  if (days === null) return "";
  if (days === 0) return t.common.today;
  if (days === 1) return t.common.yesterday;
  if (days < 7) return fmt(t.common.daysAgo, { n: days });
  return shortDate(t, iso, now);
}

/** "125 000 €" as "125 mii €" for tight spots (prices of 10 000 € and up). */
export function thousands(t: Dict, n: number | null | undefined): string {
  if (n === null || n === undefined) return "";
  return fmt(t.common.thousand, { n: num(Math.round(n / 1000)) });
}
