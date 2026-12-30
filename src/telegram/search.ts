// "Caută acum": the best deals right now, with filters. One message that edits
// itself; the whole state travels in the button data:
//   c:<view>:<svc>:<zones>:<rooms>:<price>:<page>[:<build>][:x<seed>]
// <price> is a bucket number (0 = any) or a typed amount, "a450". <build> is "n" (new
// building) or "o" (old one), left out for any, so buttons sent before it still work.
// <seed> is the shuffle of one search (withSeed): its pages carry it, a new search gets another.
// Every button carries the state it leads to, so nothing is stored per chat.
import { InlineKeyboard } from "grammy";
import type { Pool } from "pg";
import { staleSql } from "../api/listingFilters.js";
import { slugify } from "../api/slug.js";
import { CARD_SQL, DROPS_JOIN, cheapNewSql, isStudioRow, reusedPhotosSql, unit, type CardRow } from "./card.js";
import { esc, num, SITE_URL } from "./format.js";
import { fmt, plural, zoneName, type Dict, type Lang } from "./i18n/index.js";
import { isRent } from "./signals.js";

/** r: monthly rent, s: buy a flat, h: buy a house, d: daily rent (site order). */
export type Svc = "r" | "s" | "h" | "d";
export const SERVICES: readonly Svc[] = ["r", "s", "h", "d"];
/** n: new building, o: old one ("Secundar"). */
export type Build = "n" | "o";
/** k: search card, z: zones, r: rooms, p: price, b: building, l: results. */
export type View = "k" | "z" | "r" | "p" | "b" | "l";

export type SearchState = {
  svc: Svc;
  /** Bitmask over ZONES; 0 = all of Chișinău. */
  zones: number;
  /** 0 = any, 1–3, 4 = 4 or more, STUDIO (5) = studio (rooms 0 in the database). */
  rooms: number;
  /** Index into PRICE_BUCKETS[svc] + 1; 0 = any price. */
  price: number;
  /** A typed "up to" amount (€, €/month, €/day); replaces the bucket when set. */
  amount?: number;
  /** A typed "from" amount, same unit: "de la 300", "300-400 €", "от 300 до 450". */
  min?: number;
  page: number;
  /** New or old building; absent = any. Never set for houses: they have no housing_type. */
  build?: Build;
  /** Which shuffle of the results this is; absent = biggest discount first. */
  seed?: number;
};

/** listing.housing_type, spelled as the source does (with a cedilla). */
export const HOUSING_TYPE: Record<Build, string> = { n: "Construcţii noi", o: "Secundar" };

/** Button-data value for a studio; 0 already means "any rooms". */
export const STUDIO = 5;
/** A studio: a flat marked "Garsonieră" (rooms 0) or an "O cameră" ad (property_kind room). */
/** A garsonieră: an "O cameră" ad, a flat marked "Garsonieră" (rooms 0), or one the scraper flagged (studio, 025). */
export const STUDIO_SQL = (t = "") =>
  `(${t}property_kind = 'room' OR (${t}property_kind = 'apartment' AND (${t}rooms = 0 OR ${t}studio)))`;

/**
 * Caută acum shows only listings at least this much under similar ones (%), so
 * "good" stays rare. The card's verdict keeps the site's 10% rule.
 */
export const DEAL_MIN_PCT = 20;

export const ZONES = ["Centru", "Botanica", "Buiucani", "Râșcani", "Ciocana", "Telecentru", "Poșta Veche"] as const;

/** "Up to" prices per service (€, €/month, €/day). */
export const PRICE_BUCKETS: Record<Svc, readonly number[]> = {
  r: [200, 250, 300, 400, 500, 700],
  s: [50_000, 75_000, 100_000, 150_000],
  h: [75_000, 100_000, 150_000, 250_000],
  d: [25, 35, 50, 75],
};

/** Same sets as the site's /cauta?tip=…&proprietate=… */
const OFFER: Record<Svc, { offer: string; kinds: readonly string[] | null; tip: string }> = {
  r: { offer: "De închiriat lunar", kinds: null, tip: "tip=chirie" },
  s: { offer: "Vând", kinds: ["apartment", "room"], tip: "tip=vanzare&proprietate=apartament" },
  h: { offer: "Vând", kinds: ["house", "duplex", "townhouse"], tip: "tip=vanzare&proprietate=case" },
  d: { offer: "De închiriat pe zi", kinds: null, tip: "tip=zi" },
};

export const PAGE_SIZE = 5;

export const fresh = (svc: Svc): SearchState => ({ svc, zones: 0, rooms: 0, price: 0, page: 0 });

/**
 * The price part of button data: a bucket number, "a<amount>" for a typed "up to",
 * "m<min>" for a typed "from", "a<amount>m<min>" for a typed range.
 */
export const priceToken = (price: number, amount?: number, min?: number) =>
  amount || min ? `${amount ? `a${amount}` : ""}${min ? `m${min}` : ""}` : String(price);

export function encodeSearch(view: View, s: SearchState): string {
  return `c:${view}:${s.svc}:${s.zones}:${s.rooms}:${priceToken(s.price, s.amount, s.min)}:${s.page}${s.build ? `:${s.build}` : ""}${s.seed ? `:x${s.seed}` : ""}`;
}

export function decodeSearch(data: string): { view: View; state: SearchState } | null {
  const m = /^c:([kzrpbl]):([rshd]):(\d{1,3}):([0-5]):([0-6]|a\d{1,8}(?:m\d{1,8})?|m\d{1,8}):(\d{1,4})(?::([no]))?(?::x([1-9]\d{0,3}))?$/.exec(data);
  if (!m) return null;
  const zones = Number(m[3]);
  if (zones >= 1 << ZONES.length) return null;
  const svc = m[2] as Svc;
  if (!m[5]!.startsWith("a") && Number(m[5]) > PRICE_BUCKETS[svc].length) return null;
  return {
    view: m[1] as View,
    state: {
      svc, zones, rooms: svc === "h" ? 0 : Number(m[4]),
      ...(/^[am]/.test(m[5]!) ? typedPrice(m[5]!) : { price: Number(m[5]) }),
      page: Number(m[6]),
      ...(m[7] && svc !== "h" ? { build: m[7] as Build } : {}),
      ...(m[8] ? { seed: Number(m[8]) } : {}),
    },
  };
}

const MAX_SEED = 9999;

/**
 * A new search gets a random seed, so the same filters don't show everyone the same
 * five listings. A later page, or going back to the first one, keeps its own order
 * (a button from before seeds has none: the old order).
 */
export const withSeed = (s: SearchState): SearchState =>
  s.seed || s.page > 0 ? s : { ...s, seed: 1 + Math.floor(Math.random() * MAX_SEED) };

/** "a450" / "m300" / "a450m300" → the typed amounts. */
function typedPrice(token: string): { price: 0; amount?: number; min?: number } {
  const a = /a(\d+)/.exec(token);
  const m = /m(\d+)/.exec(token);
  return { price: 0, ...(a ? { amount: Number(a[1]) } : {}), ...(m ? { min: Number(m[1]) } : {}) };
}

export const toggleZone = (mask: number, i: number) => mask ^ (1 << i);
export const zoneNames = (mask: number) => ZONES.filter((_, i) => mask & (1 << i));
export const maxPrice = (s: SearchState) =>
  s.amount ? s.amount : s.price ? PRICE_BUCKETS[s.svc][s.price - 1] ?? null : null;

/** The deals: a good price (verdict under), active, one row per apartment, in Chișinău. */
export function searchWhere(s: SearchState): { sql: string; params: unknown[] } {
  const o = OFFER[s.svc];
  const params: unknown[] = [o.offer];
  const where = [
    "c.verdict = 'under'", "c.active", "c.canonical_id IS NULL", "c.city = 'Chișinău'", "c.offer_type = $1",
    `c.sim_diff_pct <= -${DEAL_MIN_PCT}`,
  ];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (o.kinds) add("c.property_kind = ANY(?)", o.kinds);
  if (s.zones) add("c.zone = ANY(?)", zoneNames(s.zones));
  // 999.md's "O cameră" ads are mostly garsoniere: they count as studios, never as 1–4 rooms.
  if (s.rooms === STUDIO) where.push(STUDIO_SQL("c."));
  else if (s.rooms) {
    where.push("c.property_kind = 'apartment'");
    if (s.rooms === 4) where.push("c.rooms >= 4");
    else add("c.rooms = ?", s.rooms);
    if (s.rooms === 1) where.push("NOT c.studio"); // studios have their own button
  }
  if (s.build) add("c.housing_type = ?", HOUSING_TYPE[s.build]);
  const max = maxPrice(s);
  if (max) add("c.price <= ?", max);
  if (s.min) add("c.price >= ?", s.min);
  return { sql: where.join(" AND "), params };
}

/**
 * Deals worth showing first are believable ones: up to 30% under similar
 * listings, biggest discount first; deeper discounts come after, closest first,
 * since far cheaper "similar" listings are often another class of flat (owner
 * feedback on alternatives, 2026-12-05). No hard cap: −45% still shows, later.
 */
export const DEEP_DISCOUNT = -30;

/**
 * Rows of the search, one per apartment. Copies the nightly grouping missed
 * (same zone, kind, rooms, m², floor or land, and price: mostly houses) count once.
 */
function dealsSql(s: SearchState) {
  const w = searchWhere(s);
  return {
    params: w.params,
    sql: `SELECT DISTINCT ON (c.zone, c.property_kind, c.rooms, c.m2, c.price, c.floor, c.land_area) c.id
          FROM listing_card c WHERE ${w.sql}
          ORDER BY c.zone, c.property_kind, c.rooms, c.m2, c.price, c.floor, c.land_area, c.id`,
  };
}

export async function countDeals(db: Pool, s: SearchState): Promise<number> {
  const q = dealsSql(s);
  const r = await db.query(`SELECT count(*)::int AS n FROM (${q.sql}) x`, q.params);
  return r.rows[0].n;
}

export type Deal = CardRow & { flagged: boolean };

/**
 * One page of deals: believable discounts (down to −30%) first, biggest first,
 * then deeper ones, closest first. Inside each 10-point band (−20 to −29.9, −30 to
 * −39.9: ceil, so a round −20.0% isn't a band of its own), listings with a
 * warning signal (reused photos, new and very cheap) go last. Old ads (staleSql:
 * first seen 60+ days ago or reposted 3+ times) come after all fresh ones, same order.
 * With a seed, only the order inside a band changes: shuffled instead of by discount.
 */
export async function findDeals(db: Pool, s: SearchState): Promise<{ rows: Deal[]; total: number }> {
  const q = dealsSql(s);
  const n = q.params.length;
  const order = (pct: string, id: string) =>
    s.seed ? `md5(${id}::text || ':${Math.trunc(s.seed)}')` : `CASE WHEN ${pct} > ${DEEP_DISCOUNT} THEN ${pct} ELSE -${pct} END`;
  const [rows, total] = await Promise.all([
    db.query(
      `WITH ids AS (${q.sql}),
       f AS MATERIALIZED (
         SELECT c.id, c.sim_diff_pct AS pct, (${reusedPhotosSql("c")} OR ${cheapNewSql("c")}) AS flagged,
           ${staleSql("c.")} AS stale
         FROM listing_card c JOIN ids USING (id)
       ),
       page AS (
         SELECT id, flagged, stale FROM f
         ORDER BY stale, (pct <= ${DEEP_DISCOUNT}),
           CASE WHEN pct > ${DEEP_DISCOUNT} THEN ceil(pct / 10) ELSE -ceil(pct / 10) END,
           flagged, ${order("pct", "id")}, id
         LIMIT $${n + 1} OFFSET $${n + 2}
       )
       SELECT ${CARD_SQL}, false AS was_copy, page.flagged
       FROM page JOIN listing_card c ON c.id = page.id ${DROPS_JOIN}
       ORDER BY page.stale, (c.sim_diff_pct <= ${DEEP_DISCOUNT}),
         CASE WHEN c.sim_diff_pct > ${DEEP_DISCOUNT} THEN ceil(c.sim_diff_pct / 10) ELSE -ceil(c.sim_diff_pct / 10) END,
         page.flagged, ${order("c.sim_diff_pct", "c.id")}, c.id`,
      [...q.params, PAGE_SIZE, s.page * PAGE_SIZE],
    ),
    countDeals(db, s),
  ]);
  return { rows: rows.rows, total };
}

/** The same search on the site. */
export function siteSearchUrl(s: SearchState): string {
  const q = [OFFER[s.svc].tip, "sub_pret=1", "sort=valoare"];
  if (s.zones) q.push(`zona=${zoneNames(s.zones).map(slugify).join(",")}`);
  if (s.rooms && s.rooms !== STUDIO) q.push(`camere=${s.rooms}`);
  if (s.build) {
    // The site keeps houses next to flats under this filter; the bot leaves them out.
    if (s.svc !== "s") q.push("proprietate=apartament");
    q.push(`fond=${s.build === "n" ? "nou" : "secundar"}`);
  }
  const max = maxPrice(s);
  if (s.min) q.push(`pret_min=${s.min}`);
  if (max) q.push(`pret_max=${max}`);
  return `${SITE_URL}/cauta?${q.join("&")}`;
}

// ── Text ──────────────────────────────────────────────────────────────────

const priceUnit = (svc: Svc, d: Dict) => (svc === "r" ? d.card.perMonth : svc === "d" ? d.card.perDay : "€");
const roomsLabel = (n: number, d: Dict, lang: Lang) =>
  n === STUDIO ? d.card.studio.toLowerCase() : n >= 4 ? d.search.rooms4 : `${n} ${plural(lang, n, d.card.rooms)}`;

/** "până la 400 €/lună", "de la 300 €/lună", "300–400 €/lună" or "orice preț". */
export function priceText(s: SearchState, d: Dict): string {
  const max = maxPrice(s);
  const u = priceUnit(s.svc, d);
  if (s.min && max) return `${num(s.min)}–${num(max)} ${u}`;
  if (s.min) return fmt(d.search.from, { price: `${num(s.min)} ${u}` });
  return max ? fmt(d.search.upTo, { price: `${num(max)} ${u}` }) : d.search.anyPrice;
}

/** "Chirie lunară · Botanica, Centru · 2 camere · până la 400 €/lună" */
export function summary(s: SearchState, d: Dict, lang: Lang): string {
  const parts = [d.search.svc[s.svc], s.zones ? zoneNames(s.zones).map((z) => zoneName(z, d)).join(", ") : d.search.allCity];
  if (s.svc !== "h") parts.push(s.rooms ? roomsLabel(s.rooms, d, lang) : d.search.anyRooms);
  if (s.build) parts.push(d.search.build[s.build].toLowerCase());
  parts.push(priceText(s, d));
  return parts.join(" · ");
}

const SVC_OF: Record<string, Svc> = { "De închiriat lunar": "r", "De închiriat pe zi": "d" };

/** "Asemănătoare" for an ad that is gone: a search with its service, sector and rooms. */
export function searchLike(c: { offer_type: string; kind_group: string; property_kind: string; zone: string | null; rooms: number | null; studio?: boolean }): SearchState {
  const svc: Svc = SVC_OF[c.offer_type] ?? (c.kind_group === "houses" ? "h" : "s");
  const zone = ZONES.indexOf(c.zone as (typeof ZONES)[number]);
  const rooms = svc === "h" ? 0 : c.property_kind === "room" ? STUDIO
    : c.property_kind !== "apartment" || c.rooms === null ? 0
    : c.rooms === 0 || c.studio ? STUDIO : Math.min(c.rooms, 4);
  return { svc, zones: zone >= 0 ? 1 << zone : 0, rooms, price: 0, page: 0 };
}

export function servicePicker(d: Dict): { text: string; kb: InlineKeyboard } {
  const b = (svc: Svc) => [d.search.svc[svc], encodeSearch("k", fresh(svc))] as const;
  return {
    text: d.search.pickService,
    kb: new InlineKeyboard().text(...b("r")).text(...b("s")).row().text(...b("h")).text(...b("d")),
  };
}

export function searchCard(s: SearchState, d: Dict, lang: Lang): { text: string; kb: InlineKeyboard } {
  const at = { ...s, page: 0 };
  const kb = new InlineKeyboard().text(d.search.zones, encodeSearch("z", at));
  if (s.svc !== "h") kb.text(d.search.rooms, encodeSearch("r", at)).row();
  kb.text(d.search.price, encodeSearch("p", at));
  if (s.svc !== "h") kb.text(d.search.building, encodeSearch("b", at));
  kb.row()
    .text(d.search.show, encodeSearch("l", at)).row()
    .text(d.search.otherService, "c:s");
  return { text: `<b>${esc(summary(s, d, lang))}</b>\n\n${d.search.intro}`, kb };
}

const check = (on: boolean, label: string) => (on ? `✓ ${label}` : label);

export function zonesScreen(s: SearchState, d: Dict): { text: string; kb: InlineKeyboard } {
  const kb = new InlineKeyboard();
  ZONES.forEach((z, i) => {
    kb.text(check(!!(s.zones & (1 << i)), zoneName(z, d)!), encodeSearch("z", { ...s, zones: toggleZone(s.zones, i) }));
    if (i % 2 === 1) kb.row();
  });
  kb.text(check(s.zones === 0, d.search.allCityBtn), encodeSearch("z", { ...s, zones: 0 })).row()
    .text(d.search.done, encodeSearch("k", s));
  return { text: d.search.pickZones, kb };
}

export function roomsScreen(s: SearchState, d: Dict): { text: string; kb: InlineKeyboard } {
  const kb = new InlineKeyboard().text(check(s.rooms === STUDIO, d.card.studio), encodeSearch("k", { ...s, rooms: STUDIO })).row();
  for (const n of [1, 2, 3, 4]) kb.text(check(s.rooms === n, n === 4 ? "4+" : String(n)), encodeSearch("k", { ...s, rooms: n }));
  kb.row().text(check(s.rooms === 0, d.search.any), encodeSearch("k", { ...s, rooms: 0 }));
  return { text: d.search.pickRooms, kb };
}

export function priceScreen(s: SearchState, d: Dict): { text: string; kb: InlineKeyboard } {
  const kb = new InlineKeyboard();
  PRICE_BUCKETS[s.svc].forEach((p, i) => {
    kb.text(check(!s.amount && s.price === i + 1, fmt(d.search.upTo, { price: `${num(p)} ${priceUnit(s.svc, d)}` })), encodeSearch("k", { ...s, price: i + 1, amount: undefined, min: undefined }));
    if (i % 2 === 1) kb.row();
  });
  kb.text(check(!maxPrice(s) && !s.min, d.search.anyPriceBtn), encodeSearch("k", { ...s, price: 0, amount: undefined, min: undefined }));
  return { text: d.search.pickPrice, kb };
}

export function buildScreen(s: SearchState, d: Dict): { text: string; kb: InlineKeyboard } {
  const kb = new InlineKeyboard();
  for (const b of ["n", "o"] as const) kb.text(check(s.build === b, d.search.build[b]), encodeSearch("k", { ...s, build: b }));
  kb.row().text(check(!s.build, d.search.anyBuild), encodeSearch("k", { ...s, build: undefined }));
  return { text: d.search.pickBuild, kb };
}

/** "1. Botanica, 2 camere, 54 m², et. 4/9 – 320 €/lună (−27%)"; ⚠ in front when a signal is on. */
export function dealLine(i: number, r: Deal, d: Dict, lang: Lang): string {
  const kind = isStudioRow(r) ? d.card.studio.toLowerCase()
    : r.kind_group === "houses" || r.property_kind !== "apartment"
      ? (d.card.kind[r.property_kind as keyof Dict["card"]["kind"]] ?? d.card.kind.apartment).toLowerCase()
      : r.rooms ? roomsLabel(r.rooms, d, lang) : null;
  const floor = r.kind_group === "apartments" && r.floor !== null
    ? (r.total_floors ? fmt(d.search.floorOf, { f: r.floor, t: r.total_floors }) : fmt(d.search.floor, { f: r.floor }))
    : null;
  const label = [zoneName(r.zone, d), kind, r.m2 ? `${num(r.m2)} ${d.card.m2}` : null, floor].filter(Boolean).join(", ");
  const perM2 = !isRent(r.offer_type) && r.price_per_m2 ? ` · ${num(r.price_per_m2)} ${d.card.perM2}` : "";
  const pct = r.sim_diff_pct === null ? "" : ` (−${Math.round(Math.abs(r.sim_diff_pct))}%)`;
  return `${r.flagged ? "⚠ " : ""}${i}. ${esc(label)} – ${num(r.price)} ${unit(r, d)}${perM2}${pct}`;
}

export function resultsScreen(
  s: SearchState, res: { rows: Deal[]; total: number }, d: Dict, lang: Lang,
): { text: string; kb: InlineKeyboard } {
  const head = `<b>${esc(summary(s, d, lang))}</b>`;
  const kb = new InlineKeyboard();
  // Changed filters are a new search: they leave the seed behind.
  const anew = { ...s, page: 0, seed: undefined };
  if (!res.rows.length) {
    if (s.zones) kb.text(d.search.widenZone, encodeSearch("l", { ...anew, zones: 0 }));
    if (maxPrice(s) || s.min) kb.text(d.search.anyPriceBtn, encodeSearch("l", { ...anew, price: 0, amount: undefined, min: undefined }));
    if (s.build) kb.text(d.search.anyBuild, encodeSearch("l", { ...anew, build: undefined }));
    kb.row().text(d.search.filters, encodeSearch("k", anew));
    return { text: `${head}\n\n${d.search.none}`, kb };
  }
  const first = s.page * PAGE_SIZE + 1;
  const lines = res.rows.map((r, i) => dealLine(first + i, r, d, lang));
  res.rows.forEach((r, i) => kb.text(String(first + i), `o:${r.id}`));
  kb.row();
  if (s.page > 0) kb.text(d.search.prev, encodeSearch("l", { ...s, page: s.page - 1 }));
  else kb.text(d.search.filters, encodeSearch("k", anew));
  if (first - 1 + res.rows.length < res.total) kb.text(d.search.more, encodeSearch("l", { ...s, page: s.page + 1 }));
  kb.row().url(d.search.site, siteSearchUrl(s));
  const warn = res.rows.some((r) => r.flagged) ? `\n\n${d.search.flagged}` : "";
  return { text: `${head}\n${d.search.found}\n\n${lines.join("\n")}\n\n${d.search.openHint}${warn}`, kb };
}
