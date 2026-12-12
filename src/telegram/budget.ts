// "Bugetul meu": where to look with this money, and is now a good time?
// One message that edits itself; state in the button data:
//   b:s                          service
//   b:r:<svc>                    rooms (skipped for houses)
//   b:p:<svc>:<rooms>            budget (rooms 0: any; houses always 0); a typed amount also works
//   b:x:<svc>:<rooms>:<budget>   result, one line per sector
//   b:z:<svc>:<rooms>:<budget>:<zone>  a sector's good-price listings (search results)
// <budget> is a bucket number, or "a<amount>" for an amount the person typed.
// Same numbers as the site: active canonical listings, notJunk, sectors with at
// least SECTOR_MIN listings, the 30-day trend from zone_daily_stats via change30d.
import { InlineKeyboard } from "grammy";
import type { Pool } from "pg";
import { change30d, SECTOR_MIN } from "../stats/trend.js";
import { notJunk } from "../stats/zoneStats.js";
import { esc, num } from "./format.js";
import { fmt, plural, zoneName, type Dict, type Lang } from "./i18n/index.js";
import { toEur } from "../config/currency.js";
import { PRICE_BUCKETS, STUDIO, STUDIO_SQL, ZONES, priceToken, type SearchState, type Svc } from "./search.js";

/** budget: bucket number (1–4); amount: a typed "up to" amount, used instead of the bucket (budget 0). */
export type BudgetState = { svc: Svc; rooms: number; budget: number; amount?: number };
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
  m = /^b:p:([rshd]):([0-5])$/.exec(data);
  if (m) return { step: "p", svc: m[1] as Svc, rooms: Number(m[2]) };
  m = /^b:([xz]):([rshd]):([0-5]):([1-6]|a\d{2,8})(?::(\d))?$/.exec(data);
  if (!m) return null;
  const typed = m[4]!.startsWith("a");
  if (!typed && Number(m[4]) > PRICE_BUCKETS[m[2] as Svc].length) return null;
  const state: BudgetState = {
    svc: m[2] as Svc, rooms: m[2] === "h" ? 0 : Number(m[3]),
    ...(typed ? { budget: 0, amount: Number(m[4]!.slice(1)) } : { budget: Number(m[4]) }),
  };
  if (m[1] === "x") return m[5] === undefined ? { step: "x", state } : null;
  const zone = Number(m[5]);
  return m[5] !== undefined && zone < ZONES.length ? { step: "z", state, zone } : null;
}

export const encodeBudget = (step: "x", s: BudgetState) => `b:${step}:${s.svc}:${s.rooms}:${priceToken(s.budget, s.amount)}`;
export const budgetMax = (s: BudgetState) => s.amount || PRICE_BUCKETS[s.svc][s.budget - 1]!;

/** The search for a sector: same service, rooms and price (the buckets are the same). */
export const sectorSearch = (s: BudgetState, zone: number): SearchState =>
  ({ svc: s.svc, zones: 1 << zone, rooms: s.rooms, price: s.budget, ...(s.amount ? { amount: s.amount } : {}), page: 0 });

/**
 * A typed amount: "450", "75 000 €", "75k", "75 mii", "80 тыс", "1.250.000".
 * Only the amount and a currency or thousands word: anything else is not an amount.
 */
export function parseAmount(text: string): number | null {
  const m = /^\s*(\d{1,3}(?:[ .\u00a0]\d{3})+|\d+)\s*(k|mii|тыс\.?|тысяч)?\s*(€|eur|euro|евро|lei|mdl|лей|\$|usd)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]!.replace(/[ .\u00a0]/g, "")) * (m[2] ? 1000 : 1);
  // Lei and dollars are converted: budgets and prices are in €.
  const cur = /lei|mdl|лей/i.test(m[3] ?? "") ? "MDL" : /\$|usd/i.test(m[3] ?? "") ? "USD" : "EUR";
  const eur = Math.round(toEur(n, cur));
  return eur > 0 ? eur : null;
}

/** Amounts that make sense per service; outside them the bot asks again. */
export const AMOUNT_RANGE: Record<Svc, readonly [number, number]> = {
  r: [50, 20_000], d: [5, 2_000], s: [5_000, 10_000_000], h: [5_000, 10_000_000],
};

const OFFER: Record<Svc, { offer: string; kind: "apartments" | "houses" }> = {
  r: { offer: "De închiriat lunar", kind: "apartments" },
  s: { offer: "Vând", kind: "apartments" },
  h: { offer: "Vând", kind: "houses" },
  d: { offer: "De închiriat pe zi", kind: "apartments" },
};
/**
 * rooms_group values of listing_card / zone_daily_stats; rooms 0 (any) = every apartment group.
 * Studios and "O cameră" ads are in group "1"; roomsWhere() tells them from 1-room flats.
 */
const roomsGroups = (s: BudgetState) =>
  s.svc === "h" ? ["all"] : s.rooms === 0 || s.rooms === STUDIO ? ["1", "2", "3", "4+"].slice(0, s.rooms ? 1 : 4)
    : [s.rooms === 4 ? "4+" : String(s.rooms)];

/** A rooms choice means a flat with exactly that many rooms; a studio also takes "O cameră" ads. */
const roomsWhere = (s: BudgetState) =>
  s.svc === "h" || s.rooms === 0 ? "true" : s.rooms === STUDIO ? STUDIO_SQL()
    : `property_kind = 'apartment' AND ${s.rooms === 4 ? "rooms >= 4" : `rooms = ${s.rooms}`}${s.rooms === 1 ? " AND NOT studio" : ""}`;

export type Sector = {
  zone: string;
  zoneIndex: number;
  offers: number;
  m2: number;
  /** % change of the sector's average over 30 days; null without enough history. */
  trend: number | null;
};

/** Trend threshold: within ±2% the prices count as stable. */
export const STABLE_PCT = 2;

export async function budgetSectors(db: Pool, s: BudgetState): Promise<Sector[]> {
  const o = OFFER[s.svc];
  const rg = roomsGroups(s);
  const rows = (await db.query(
    `SELECT zone, count(*)::int AS offers, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY m2))::numeric)::int AS m2
     FROM listing_card
     WHERE canonical_id IS NULL AND active AND city = 'Chișinău' AND zone = ANY($1)
       AND offer_type = $2 AND kind_group = $3 AND rooms_group = ANY($4) AND price <= $5
       AND ${notJunk("price_per_m2")} AND ${roomsWhere(s)}
     GROUP BY zone HAVING count(*) >= ${SECTOR_MIN}`,
    [ZONES, o.offer, o.kind, rg, budgetMax(s)],
  )).rows;
  if (!rows.length) return [];

  // The sector's daily average (price for rents, €/m² for sales), last ~35 days.
  // Several room groups (any rooms): their averages weighted by their counts.
  const hist = (await db.query(
    `SELECT zone, to_char(date, 'YYYY-MM-DD') AS date, sum(count)::int AS count,
       (sum((CASE WHEN $2 = 'Vând' THEN avg_price_m2 ELSE avg_price END) * count) / nullif(sum(count), 0))::float AS v
     FROM zone_daily_stats
     WHERE city = 'Chișinău' AND zone = ANY($1) AND offer_type = $2 AND kind_group = $3 AND rooms_group = ANY($4)
       AND date >= CURRENT_DATE - 35
     GROUP BY zone, date
     ORDER BY zone, date`,
    [rows.map((r) => r.zone), o.offer, o.kind, rg],
  )).rows;

  const sectors = rows.map((r): Sector => {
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
      trend: change30d(series),
    };
  });
  return sectors.sort((a, b) => b.offers - a.offers || a.zoneIndex - b.zoneIndex);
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
  if (s.svc !== "h") {
    parts.push(s.rooms === 0 ? d.search.anyRooms : s.rooms === STUDIO ? d.card.studio : s.rooms >= 4 ? d.search.rooms4 : `${s.rooms} ${plural(lang, s.rooms, d.card.rooms)}`);
  }
  parts.push(fmt(d.search.upTo, { price: `${num(budgetMax(s))} ${unit(s.svc, d)}` }));
  return parts.join(" · ");
}

/** "Ciocana — 41 m² în medie · 14 oferte · prețuri stabile" */
export function sectorLine(x: Sector, d: Dict, lang: Lang): string {
  const trend = trendWord(x.trend, d);
  return [
    `<b>${esc(zoneName(x.zone, d)!)}</b> — ${fmt(d.budget.size, { m2: num(x.m2) })}`,
    fmt(d.budget.counts, { n: x.offers, offers: plural(lang, x.offers, d.search.offers) }),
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
  const kb = new InlineKeyboard().text(d.card.studio, `b:p:${svc}:${STUDIO}`).row();
  for (const n of [1, 2, 3, 4]) kb.text(n === 4 ? "4+" : String(n), `b:p:${svc}:${n}`);
  return { text: d.search.pickRooms, kb: kb.row().text(d.search.any, `b:p:${svc}:0`).row().text(d.search.prev, "b:s") };
}

/** The example amount in the budget question, per service. */
export const BUDGET_EXAMPLE: Record<Svc, string> = { r: "350", d: "40", s: "65000", h: "65000" };

export function budgetPrices(svc: Svc, rooms: number, d: Dict): Screen {
  const kb = new InlineKeyboard();
  PRICE_BUCKETS[svc].forEach((p, i) => {
    kb.text(fmt(d.search.upTo, { price: `${num(p)} ${unit(svc, d)}` }), encodeBudget("x", { svc, rooms, budget: i + 1 }));
    if (i % 2 === 1) kb.row();
  });
  return { text: fmt(d.budget.pickBudgetTyped, { ex: BUDGET_EXAMPLE[svc] }), kb: kb.text(d.search.prev, svc === "h" ? "b:s" : `b:r:${svc}`) };
}

const MAX_SECTORS = 7;

export function budgetResult(s: BudgetState, sectors: Sector[], d: Dict, lang: Lang): Screen {
  const head = `<b>${esc(budgetSummary(s, d, lang))}</b>`;
  const kb = new InlineKeyboard();
  const back = s.svc === "h" ? "b:p:h:0" : `b:p:${s.svc}:${s.rooms}`;
  if (!sectors.length) {
    // A bigger budget: the next bucket above the current one (or above the typed amount).
    const next = PRICE_BUCKETS[s.svc].findIndex((p) => p > budgetMax(s));
    if (next >= 0) kb.text(d.budget.more, encodeBudget("x", { svc: s.svc, rooms: s.rooms, budget: next + 1 }));
    kb.text(d.budget.change, back);
    return { text: `${head}\n\n${d.budget.none}`, kb };
  }
  const shown = sectors.slice(0, MAX_SECTORS);
  // Only mention the trend when a line shows one (rents need 30 days of full history).
  const intro = shown.some((x) => trendWord(x.trend, d)) ? `${d.budget.intro} ${d.budget.trendNote}` : d.budget.intro;
  // Two sectors per row; a row is only started when it gets a button (no empty rows).
  shown.forEach((x, i) => {
    if (i > 0 && i % 2 === 0) kb.row();
    kb.text(zoneName(x.zone, d)!, `b:z:${s.svc}:${s.rooms}:${priceToken(s.budget, s.amount)}:${x.zoneIndex}`);
  });
  kb.row().text(d.budget.change, back);
  return {
    text: `${head}\n${intro}\n\n${shown.map((x) => sectorLine(x, d, lang)).join("\n")}\n\n${d.budget.hint}`,
    kb,
  };
}
