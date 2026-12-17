// Link-free Page posts that grow the Page between the linked offers posts:
//   npm run fb:draft -- --variant piata   "piața săptămânii": the typical rent per sector, from our data
//   npm run fb:draft -- --variant sfat    a short practical tip, rotating weekly (TIPS below)
// Meta may cap some Pages at 2 link posts/comments a month, so these carry no link at
// all (post or comment): most weeks then need only the 2 linked offers posts.
// Same text rules as text.ts: Romanian plus one Russian line, no em dash, no exclamation
// marks, never the source site's name, only facts we can back.
import type { Pool } from "pg";
import { arrow, weeklyMedians, type SectorWeek } from "../telegram/channelPosts.js";
import { COMMENT_CTA, RU_CTA } from "./text.js";

/** The variants that write a link-free post instead of the offers post. */
export const GROWTH_VARIANTS = ["piata", "sfat"] as const;
export type GrowthVariant = (typeof GROWTH_VARIANTS)[number];
export const isGrowthVariant = (v: string | null | undefined): v is GrowthVariant =>
  GROWTH_VARIANTS.includes(v as GrowthVariant);


const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const dm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// ── piata: the market this week ──

/** The main sectors of Chișinău, in the post's order. */
export const MARKET_ZONES = ["Botanica", "Buiucani", "Râșcani", "Ciocana", "Centru", "Telecentru"] as const;
/** "Cheap" for the new-listings count: a monthly rent at or under this many €. */
export const CHEAP_MAX = 400;
/** Each rooms block needs at least this many sectors (with 5+ listings each), or there is no post. */
export const MIN_SECTORS = 3;

export type Market = {
  /** The 7 days before `today`: first and last day. */
  from: string; to: string;
  /** Typical rent per sector, MARKET_ZONES order; only sectors with enough listings. */
  one: SectorWeek[]; two: SectorWeek[];
  /** Flats for monthly rent first seen in [from, to] at or under CHEAP_MAX €. */
  cheapNew: number;
};

/** A median as posted: to the nearest 10 €. */
export const round10 = (n: number) => Math.round(n / 10) * 10;

/** Flats for monthly rent in Chișinău first seen in the 7 days before today, at or under CHEAP_MAX €. */
export async function cheapNewCount(db: Pool, today: string): Promise<number> {
  const r = await db.query(
    `SELECT count(*)::int AS n FROM listing_card c
     WHERE c.canonical_id IS NULL AND c.city = 'Chișinău' AND c.offer_type = 'De închiriat lunar'
       AND c.property_kind = 'apartment' AND c.price <= $2 AND c.price_per_m2 >= 4
       AND c.first_seen BETWEEN $1::date - 7 AND $1::date - 1`,
    [today, CHEAP_MAX],
  );
  return r.rows[0]?.n ?? 0;
}

/** Sorts and keeps the main sectors of one rooms block. */
export function sectorBlock(rows: SectorWeek[], rooms: 1 | 2): SectorWeek[] {
  return MARKET_ZONES.flatMap((z) => rows.filter((r) => r.zone === z && r.rooms === rooms));
}

/** The week's market from the database (reads only), or null when a rooms block has too few sectors. */
export async function marketWeek(db: Pool, today: string): Promise<Market | null> {
  const rows = await weeklyMedians(db, today);
  const one = sectorBlock(rows, 1);
  const two = sectorBlock(rows, 2);
  if (one.length < MIN_SECTORS || two.length < MIN_SECTORS) return null;
  return { from: addDays(today, -7), to: addDays(today, -1), one, two, cheapNew: await cheapNewCount(db, today) };
}

const sectorLine = (s: SectorWeek) => [`${s.zone}: ${num(round10(s.now))} €`, arrow(s)].filter(Boolean).join(" ");

/** The "piața săptămânii" post: no links, ends with the comment invitation. */
export function marketText(m: Market): string {
  const withArrows = [...m.one, ...m.two].some((s) => arrow(s) !== "");
  return [
    `Piața chiriilor în Chișinău, ${dm(m.from)}-${dm(m.to)}`,
    "Chiria lunară tipică (mediana) a apartamentelor din anunțurile săptămânii, pe sectoare:",
    "",
    "1 cameră", ...m.one.map(sectorLine),
    "",
    "2 camere", ...m.two.map(sectorLine),
    ...(withArrows ? ["", "Săgeata arată schimbarea față de săptămâna dinainte."] : []),
    "",
    `Anunțuri noi cu chirie de până la ${CHEAP_MAX} €/lună în aceste 7 zile: ${num(m.cheapNew)}.`,
    "",
    COMMENT_CTA,
    `Типичная аренда квартир по секторам Кишинёва за неделю. ${RU_CTA}`,
    "",
    "#chirie #chisinau #apartamente #piatachiriilor",
  ].join("\n");
}

// ── sfat: a practical tip ──

export type Tip = {
  slug: string;
  /** Headline after "Sfatul săptămânii: ". */
  title: string;
  /** The tip, one sentence or point per line. */
  lines: string[];
  /** Its gist in Russian (the post's Russian line, before RU_CTA). */
  ru: string;
};

/**
 * The tips, posted in this order, one a week. Only what we can back: the "sub prețul
 * pieței" rule is the one in refresh_listing_similar() (src/db/migration/011_similar.sql).
 */
export const TIPS: readonly Tip[] = [
  {
    slug: "subpiata",
    title: "ce înseamnă „sub prețul pieței”",
    lines: [
      "Pe RentRadar, un anunț primește eticheta „sub prețul pieței” când chiria e cu cel puțin 10% sub mediana anunțurilor asemănătoare: aceeași zonă, același număr de camere, o suprafață apropiată.",
      "Comparăm doar când există cel puțin 5 anunțuri asemănătoare.",
      "Dacă prețul e cu peste jumătate sub mediană, nu punem nicio etichetă: un asemenea preț poate fi o greșeală în anunț sau o momeală și merită verificat de două ori.",
    ],
    ru: "«Ниже рынка» у нас значит минимум на 10% дешевле медианы похожих объявлений.",
  },
  {
    slug: "dublat",
    title: "cum recunoașteți un anunț dublat",
    lines: [
      "Același apartament apare des în mai multe anunțuri: republicat de proprietar sau pus de una ori mai multe agenții, uneori cu alt preț.",
      "Comparați pozele, etajul, suprafața și strada.",
      "Dacă aceleași poze apar la prețuri diferite, întrebați direct care e prețul real și cine e proprietarul.",
      "RentRadar unește anunțurile republicate și păstrează fiecare schimbare de preț, ca să vedeți dacă prețul a urcat sau a coborât.",
    ],
    ru: "Одна квартира часто висит в нескольких объявлениях: сравнивайте фото, этаж и площадь.",
  },
  {
    slug: "avans",
    title: "înainte să dați avans sau garanție",
    lines: [
      "Vedeți apartamentul pe viu, nu doar în poze.",
      "Cereți să vedeți actul de proprietate sau procura celui care închiriază, împreună cu buletinul lui.",
      "Treceți în contract chiria, garanția, cine plătește facturile și în ce condiții se întoarce garanția.",
      "Plătiți contra chitanță sau prin transfer și nu dați bani pentru un apartament pe care nu l-ați văzut.",
    ],
    ru: "Не платите залог за квартиру, которую не видели вживую, и просите документ о собственности.",
  },
  {
    slug: "agentie",
    title: "agenție sau proprietar",
    lines: [
      "Un anunț de agenție se vede adesea după același număr de telefon în multe anunțuri diferite și după textul copiat de la un apartament la altul.",
      "Nu e neapărat rău, dar întrebați de la primul telefon dacă se plătește comision, cât e și cine îl plătește.",
      "Așa nu aflați abia la semnarea contractului.",
    ],
    ru: "Сразу спрашивайте, есть ли комиссия агентства и сколько она составляет.",
  },
  {
    slug: "vizionare",
    title: "ce verificați la vizionare",
    lines: [
      "Încălzirea: autonomă sau centralizată, și cât au fost facturile iarna trecută.",
      "Apa: presiunea și cât de repede vine apa caldă.",
      "Ferestrele, umezeala din colțuri și electrocasnicele care rămân în apartament.",
      "În ziua mutării fotografiați contoarele și treceți cifrele în contract sau într-un act de predare.",
    ],
    ru: "На просмотре проверьте отопление, воду и окна, а при заселении сфотографируйте счётчики.",
  },
  {
    slug: "pret",
    title: "cum vă dați seama dacă prețul e corect",
    lines: [
      "Comparați cu apartamente de același tip din aceeași zonă: număr de camere, suprafață, bloc nou sau vechi.",
      "Pe RentRadar, la anunțurile care au destule anunțuri asemănătoare vedeți și prețul lor obișnuit.",
      "Dacă cererea e mult peste el, aveți un argument concret la negociere.",
    ],
    ru: "Сравните цену с похожими квартирами в том же районе: это лучший аргумент на переговорах.",
  },
];

/** Weeks since the Monday before 1970-01-01 (a Thursday): a new number every Monday. */
export const weekNumber = (day: string) => Math.floor((Date.parse(`${day}T00:00:00Z`) / 86_400_000 + 3) / 7);

/** This week's tip: the list in order, one a week, starting again at the end. */
export const tipOfWeek = (day: string, tips: readonly Tip[] = TIPS): Tip => tips[weekNumber(day) % tips.length]!;

/** The tip post: no links, ends with the comment invitation. */
export function tipText(tip: Tip): string {
  return [
    `Sfatul săptămânii: ${tip.title}`,
    "",
    ...tip.lines,
    "",
    COMMENT_CTA,
    `${tip.ru} ${RU_CTA}`,
    "",
    "#chirie #chisinau #sfaturi",
  ].join("\n");
}
