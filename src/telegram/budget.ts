// "Bugetul meu": where to look with this money, and is now a good time?
// One message that edits itself; state in the button data:
//   b:s                          service
//   b:r:<svc>                    rooms (skipped for houses)
//   b:p:<svc>:<rooms>            budget
//   b:x:<svc>:<rooms>:<budget>   result, one line per sector
//   b:z:<svc>:<rooms>:<budget>:<zone>  a sector's good-price listings (search results)
// Same numbers as the site: active canonical listings, notJunk, sectors with at
// least SECTOR_MIN listings, the 30-day trend from zone_daily_stats via change30d.
import { InlineKeyboard } from "grammy";
import type { Pool } from "pg";
import { change30d, SECTOR_MIN } from "../stats/trend.js";
import { notJunk } from "../stats/zoneStats.js";
import { esc, num } from "./format.js";
import { fmt, plural, zoneName, type Dict, type Lang } from "./i18n/index.js";
import { PRICE_BUCKETS, ZONES, countDeals, type SearchState, type Svc } from "./search.js";

export type BudgetState = { svc: Svc; rooms: number; budget: number };
export type BudgetQuery =
  | { step: "s" }
  | { step: "r"; svc: Svc }
  | { step: "p"; svc: Svc; rooms: number }
  | { step: "x"; state: BudgetState }
  | { step: "z"; state: BudgetState; zone: number };

export function decodeBudget(data: string): BudgetQuery | null {
  if (data === "b:s") return { step: "s" };
  let m = /^b:r:([rshd])$/.exec(data);
  if (m) return { step: "r", svc: m[1] as Svc };
  m = /^b:p:([rshd]):([0-4])$/.exec(data);
  if (m) return { step: "p", svc: m[1] as Svc, rooms: Number(m[2]) };
  m = /^b:([xz]):([rshd]):([0-4]):([1-4])(?::(\d))?$/.exec(data);
  if (!m) return null;
  const state: BudgetState = { svc: m[2] as Svc, rooms: m[2] === "h" ? 0 : Number(m[3]), budget: Number(m[4]) };
  if (m[1] === "x") return m[5] === undefined ? { step: "x", state } : null;
  const zone = Number(m[5]);
  return m[5] !== undefined && zone < ZONES.length ? { step: "z", state, zone } : null;
}

export const encodeBudget = (step: "x", s: BudgetState) => `b:${step}:${s.svc}:${s.rooms}:${s.budget}`;
export const budgetMax = (s: BudgetState) => PRICE_BUCKETS[s.svc][s.budget - 1]!;

/** The search for a sector: same service, rooms and price bucket (the buckets are the same). */
export const sectorSearch = (s: BudgetState, zone: number): SearchState =>
  ({ svc: s.svc, zones: 1 << zone, rooms: s.rooms, price: s.budget, page: 0 });

const OFFER: Record<Svc, { offer: string; kind: "apartments" | "houses" }> = {
  r: { offer: "De închiriat lunar", kind: "apartments" },
  s: { offer: "Vând", kind: "apartments" },
  h: { offer: "Vând", kind: "houses" },
  d: { offer: "De închiriat pe zi", kind: "apartments" },
};
/** rooms_group of listing_card / zone_daily_stats. */
const roomsGroup = (s: BudgetState) => (s.svc === "h" ? "all" : s.rooms >= 4 ? "4+" : String(s.rooms));

export type Sector = {
  zone: string;
  zoneIndex: number;
  offers: number;
  /** Good-price listings, counted like Caută acum (one per apartment). */
  good: number;
  m2: number;
  /** % change of the sector's average over 30 days; null without enough history. */
  trend: number | null;
};

/** Trend threshold: within ±2% the prices count as stable. */
export const STABLE_PCT = 2;

export async function budgetSectors(db: Pool, s: BudgetState): Promise<Sector[]> {
  const o = OFFER[s.svc];
  const rg = roomsGroup(s);
  const rows = (await db.query(
    `SELECT zone, count(*)::int AS offers, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY m2))::numeric)::int AS m2
     FROM listing_card
     WHERE canonical_id IS NULL AND active AND city = 'Chișinău' AND zone = ANY($1)
       AND offer_type = $2 AND kind_group = $3 AND rooms_group = $4 AND price <= $5
       AND ${notJunk("price_per_m2")}
     GROUP BY zone HAVING count(*) >= ${SECTOR_MIN}`,
    [ZONES, o.offer, o.kind, rg, budgetMax(s)],
  )).rows;
  if (!rows.length) return [];

  // The sector's daily average (price for rents, €/m² for sales), last ~35 days.
  const hist = (await db.query(
    `SELECT zone, to_char(date, 'YYYY-MM-DD') AS date, count,
       (CASE WHEN $2 = 'Vând' THEN avg_price_m2 ELSE avg_price END)::float AS v
     FROM zone_daily_stats
     WHERE city = 'Chișinău' AND zone = ANY($1) AND offer_type = $2 AND kind_group = $3 AND rooms_group = $4
       AND date >= CURRENT_DATE - 35
     ORDER BY zone, date`,
    [rows.map((r) => r.zone), o.offer, o.kind, rg],
  )).rows;

  const sectors = await Promise.all(rows.map(async (r): Promise<Sector> => {
    const zoneIndex = ZONES.indexOf(r.zone);
    // Days counted on far fewer listings than today (back-filled estimates from
    // before rents were fully covered) would make a fake trend: leave them out.
    const own = hist.filter((h) => h.zone === r.zone && h.v !== null);
    const today = own.at(-1)?.count ?? 0;
    const series = own
      .filter((h) => h.count >= Math.max(SECTOR_MIN, today / 2))
      .map((h) => ({ date: h.date, avgM2: h.v }));
    return {
      zone: r.zone, zoneIndex, offers: r.offers, m2: r.m2,
      good: await countDeals(db, sectorSearch(s, zoneIndex)),
      trend: change30d(series),
    };
  }));
  return sectors.sort((a, b) => b.good - a.good || b.offers - a.offers || a.zoneIndex - b.zoneIndex);
}

// ── Text ──────────────────────────────────────────────────────────────────

const unit = (svc: Svc, d: Dict) => (svc === "r" ? d.card.perMonth : svc === "d" ? d.card.perDay : "€");

export function trendWord(pct: number | null, d: Dict): string | null {
  if (pct === null) return null;
  if (Math.abs(pct) <= STABLE_PCT) return d.budget.stable;
  const p = Math.round(Math.abs(pct));
  return pct > 0 ? fmt(d.budget.up, { pct: p }) : fmt(d.budget.down, { pct: p });
}

/** "Chirie lunară · 1 cameră · până la 400 €/lună" */
export function budgetSummary(s: BudgetState, d: Dict, lang: Lang): string {
  const parts = [d.search.svc[s.svc]];
  if (s.svc !== "h") parts.push(s.rooms >= 4 ? d.search.rooms4 : `${s.rooms} ${plural(lang, s.rooms, d.card.rooms)}`);
  parts.push(fmt(d.search.upTo, { price: `${num(budgetMax(s))} ${unit(s.svc, d)}` }));
  return parts.join(" · ");
}

/** "Ciocana — 41 m² în medie · 14 oferte, 5 cu preț bun · prețuri stabile" */
export function sectorLine(x: Sector, d: Dict, lang: Lang): string {
  const trend = trendWord(x.trend, d);
  return [
    `<b>${esc(zoneName(x.zone, d)!)}</b> — ${fmt(d.budget.size, { m2: num(x.m2) })}`,
    fmt(d.budget.counts, { n: x.offers, offers: plural(lang, x.offers, d.search.offers), good: x.good }),
    trend,
  ].filter(Boolean).join(" · ");
}

type Screen = { text: string; kb: InlineKeyboard };

export function budgetServices(d: Dict): Screen {
  const b = (svc: Svc) => [d.search.svc[svc], svc === "h" ? `b:p:h:0` : `b:r:${svc}`] as const;
  return {
    text: d.budget.pickService,
    kb: new InlineKeyboard().text(...b("r")).text(...b("s")).row().text(...b("h")).text(...b("d")),
  };
}

export function budgetRooms(svc: Svc, d: Dict): Screen {
  const kb = new InlineKeyboard();
  for (const n of [1, 2, 3, 4]) kb.text(n === 4 ? "4+" : String(n), `b:p:${svc}:${n}`);
  return { text: d.search.pickRooms, kb: kb.row().text(d.search.prev, "b:s") };
}

export function budgetPrices(svc: Svc, rooms: number, d: Dict): Screen {
  const kb = new InlineKeyboard();
  PRICE_BUCKETS[svc].forEach((p, i) => {
    kb.text(fmt(d.search.upTo, { price: `${num(p)} ${unit(svc, d)}` }), encodeBudget("x", { svc, rooms, budget: i + 1 }));
    if (i % 2 === 1) kb.row();
  });
  return { text: d.budget.pickBudget, kb: kb.text(d.search.prev, svc === "h" ? "b:s" : `b:r:${svc}`) };
}

const MAX_SECTORS = 7;

export function budgetResult(s: BudgetState, sectors: Sector[], d: Dict, lang: Lang): Screen {
  const head = `<b>${esc(budgetSummary(s, d, lang))}</b>`;
  const kb = new InlineKeyboard();
  const back = s.svc === "h" ? "b:p:h:0" : `b:p:${s.svc}:${s.rooms}`;
  if (!sectors.length) {
    if (s.budget < PRICE_BUCKETS[s.svc].length) kb.text(d.budget.more, encodeBudget("x", { ...s, budget: s.budget + 1 }));
    kb.text(d.budget.change, back);
    return { text: `${head}\n\n${d.budget.none}`, kb };
  }
  const shown = sectors.slice(0, MAX_SECTORS);
  // Only mention the trend when a line shows one (rents need 30 days of full history).
  const intro = shown.some((x) => trendWord(x.trend, d)) ? `${d.budget.intro} ${d.budget.trendNote}` : d.budget.intro;
  // Two sectors per row; a row is only started when it gets a button (no empty rows).
  shown.forEach((x, i) => {
    if (i > 0 && i % 2 === 0) kb.row();
    kb.text(`${zoneName(x.zone, d)} (${x.good})`, `b:z:${s.svc}:${s.rooms}:${s.budget}:${x.zoneIndex}`);
  });
  kb.row().text(d.budget.change, back);
  return {
    text: `${head}\n${intro}\n\n${shown.map((x) => sectorLine(x, d, lang)).join("\n")}\n\n${d.budget.hint}`,
    kb,
  };
}
