// The verdict card: what a listing is worth compared with similar ones, with
// warning signals, facts and cheaper similar flats. Numbers come from
// listing_card and similar_pairs(), the same ones the site shows.
import { InlineKeyboard } from "grammy";
import type { Pool } from "pg";
import { notJunk } from "../stats/zoneStats.js";
import { esc, listingUrl, num } from "./format.js";
import { fmt, plural, zoneName, type Dict, type Lang } from "./i18n/index.js";
import { isRent, signalsOf, warningLines, type Signal } from "./signals.js";

export type CardRow = {
  id: number;
  offer_type: string;
  property_kind: string;
  /** Garsonieră flag (025); see isStudioRow. */
  studio?: boolean;
  kind_group: string;
  zone: string | null;
  rooms: number | null;
  m2: number | null;
  price: number;
  price_per_m2: number | null;
  floor: number | null;
  total_floors: number | null;
  land_area: number | null;
  link: string;
  images: string[] | null;
  active: boolean;
  verdict: "under" | "fair" | "over" | null;
  sim_median: number | null;
  sim_diff_pct: number | null;
  sim_n: number | null;
  sim_scope: "zone" | "2km" | "city" | null;
  /** Days since first seen (0 = today). */
  days: number | null;
  repost_count: number;
  /** Price drops that aren't typos (014_data_quality.sql: not under half the old price). */
  drops: number;
  drop_total: number;
  junk: boolean;
  /** The link was a copy or repost; this is the apartment's own row. */
  was_copy: boolean;
  reused_photos: boolean;
  /** Alternatives only: how much cheaper than the card's listing, in % (negative). */
  vs_pct?: number | null;
  /** Read live from 999.md and compared with similar_estimate(): no history, no site page. */
  estimate?: boolean;
};

const SCOPES = ["zone", "2km", "city"] as const;

/**
 * Rents only: a photo file of this ad is also in another active rent ad that
 * isn't a copy of the same flat, and that ad is in another zone or this one is
 * at least 15% cheaper. That is how fake listings look (real photos, bait price).
 * Sales are left out: agencies post the same flat in several zones on purpose.
 * Checked on production data on 2026-12-05: about 7% of rents.
 */
export const reusedPhotosSql = (a: string) => `(${a}.offer_type <> 'Vând' AND ${a}.images IS NOT NULL AND EXISTS (
  SELECT 1 FROM listing_card o
  WHERE o.active AND o.images && ${a}.images AND o.offer_type = ${a}.offer_type
    AND coalesce(o.canonical_id, o.id) <> coalesce(${a}.canonical_id, ${a}.id)
    AND (o.zone IS DISTINCT FROM ${a}.zone OR ${a}.price <= o.price * 0.85)))`;

/** The "cheap_new" signal in SQL (signals.ts): a rent at least 30% under, first seen in the last 3 days. */
export const cheapNewSql = (a: string) =>
  `(${a}.offer_type <> 'Vând' AND ${a}.sim_diff_pct <= -30 AND ${a}.first_seen >= CURRENT_DATE - 3)`;

/** What a card needs from listing_card, for the row aliased c. */
export const CARD_SQL = `
  c.id, c.offer_type, c.property_kind, c.kind_group, c.zone, c.rooms, c.studio,
  c.m2::float AS m2, c.price::float AS price, c.price_per_m2::float AS price_per_m2,
  c.floor, c.total_floors, c.land_area::float AS land_area, c.link, c.images, c.active, c.verdict,
  c.sim_median::float AS sim_median, c.sim_diff_pct::float AS sim_diff_pct, c.sim_n, c.sim_scope,
  (CURRENT_DATE - c.first_seen)::int AS days, coalesce(c.repost_count, 0)::int AS repost_count,
  (c.price_per_m2 IS NOT NULL AND NOT (${notJunk("c.price_per_m2", "c.kind_group", "c.offer_type")})) AS junk,
  ${reusedPhotosSql("c")} AS reused_photos,
  coalesce(d.n, 0)::int AS drops, coalesce(d.total, 0)::float AS drop_total`;

export const DROPS_JOIN = `
  LEFT JOIN LATERAL (
    SELECT count(*) AS n, sum(h.old_price - h.new_price) AS total FROM price_history h
    WHERE h.property_id = c.id AND h.new_price < h.old_price AND h.new_price >= h.old_price * 0.5
  ) d ON true`;

/** The card for a 999.md ad id; for a copy or repost, the apartment's own card. Null when we don't have the ad. */
export async function findCard(db: Pool, idExtern: string): Promise<CardRow | null> {
  const hit = await db.query(
    `SELECT c.id, c.canonical_id FROM listing l JOIN listing_card c ON c.id = l.id WHERE l.id_extern = $1`,
    [idExtern],
  );
  const h = hit.rows[0];
  if (!h) return null;
  const id = h.canonical_id ?? h.id;
  const r = await db.query(`SELECT ${CARD_SQL} FROM listing_card c ${DROPS_JOIN} WHERE c.id = $1`, [id]);
  const row = r.rows[0];
  return row ? { ...row, was_copy: h.canonical_id !== null } : null;
}

/** The card for one of our listing ids (search results). */
export async function findCardById(db: Pool, id: number): Promise<CardRow | null> {
  const r = await db.query(`SELECT ${CARD_SQL} FROM listing_card c ${DROPS_JOIN} WHERE c.id = $1`, [id]);
  return r.rows[0] ? { ...r.rows[0], was_copy: false } : null;
}

/**
 * Alternatives are filled closest first, by how much cheaper they are than the
 * listing (compared value: €/m² for sales, price for rents): 3–15%, then
 * 15–30%, then more. Far cheaper "similar" flats are often another class (no
 * renovation, worse building), so they only show when nothing closer exists.
 * No hard cap (owner feedback, 2026-12-05): a 40% cheaper flat can be right.
 */
export const ALT_TIERS = [0.15, 0.3] as const;
/** At least this much cheaper, or it isn't worth showing. */
export const ALT_MIN_CHEAPER = 0.03;

/**
 * Up to `limit` similar flats from the same set as the site's "similar" list
 * (similar_pairs within the card's scope), at least 3% cheaper than this one,
 * with a verdict and no warning signal. Closest tier first (ALT_TIERS); within
 * 3–15% the biggest saving first, past it the closest first. `vs_pct` is how much cheaper than this listing, in %.
 */
export async function cheaperSimilar(db: Pool, card: CardRow, limit = 3): Promise<CardRow[]> {
  if (!card.sim_scope) return [];
  const scope = SCOPES.indexOf(card.sim_scope);
  const r = await db.query(
    `SELECT ${CARD_SQL}, false AS was_copy, round((p.mv / p.v - 1) * 100)::int AS vs_pct
     FROM similar_pairs(ARRAY[$1::int]) p
     JOIN listing_card c ON c.id = p.match_id
     ${DROPS_JOIN}
     WHERE p.scope <= $2 AND p.mv <= p.v * (1 - $4::numeric)
       AND c.verdict IS NOT NULL
       AND NOT ${cheapNewSql("c")}
       AND NOT ${reusedPhotosSql("c")}
     ORDER BY CASE WHEN p.mv >= p.v * (1 - $5::numeric) THEN 0 WHEN p.mv >= p.v * (1 - $6::numeric) THEN 1 ELSE 2 END,
       -- within 3–15%: the biggest saving first; past it: the closest first
       CASE WHEN p.mv >= p.v * (1 - $5::numeric) THEN p.mv / p.v ELSE -(p.mv / p.v) END, c.id
     LIMIT $3`,
    [card.id, scope, limit, ALT_MIN_CHEAPER, ALT_TIERS[0], ALT_TIERS[1]],
  );
  return r.rows.map((x) => ({ ...x, was_copy: false }));
}

// ── Text ──────────────────────────────────────────────────────────────────

export const unit = (r: CardRow, d: Dict) =>
  r.offer_type === "De închiriat pe zi" ? d.card.perDay : isRent(r.offer_type) ? d.card.perMonth : "€";

/** A studio, as STUDIO_SQL counts it: an "O cameră" ad, a flat marked "Garsonieră", or flagged by the scraper. */
export const isStudioRow = (r: { property_kind: string; rooms: number | null; studio?: boolean | null }) =>
  r.property_kind === "room" || (r.property_kind === "apartment" && (r.rooms === 0 || !!r.studio));

/** "Apartament cu 2 camere" / "Garsonieră" / "Casă" */
export function what(r: CardRow, d: Dict, lang: Lang): string {
  if (isStudioRow(r)) return d.card.studio;
  const kind = d.card.kind[r.property_kind as keyof Dict["card"]["kind"]] ?? d.card.kind.apartment;
  if (r.property_kind !== "apartment") return kind;
  if (!r.rooms) return kind;
  return fmt(d.card.withRooms, { kind, n: r.rooms, rooms: plural(lang, r.rooms, d.card.rooms) });
}

export function headline(r: CardRow, d: Dict, lang: Lang): string {
  return r.zone ? `${what(r, d, lang)}, ${zoneName(r.zone, d)}` : what(r, d, lang);
}

/** "52 m² · etaj 7/9" or "120 m² · teren 6 ari" */
function sizeLine(r: CardRow, d: Dict): string {
  const parts: string[] = [];
  if (r.m2) parts.push(`${num(r.m2)} ${d.card.m2}`);
  if (r.floor !== null && r.kind_group === "apartments") {
    parts.push(r.total_floors ? fmt(d.card.floorOf, { f: r.floor, t: r.total_floors }) : fmt(d.card.floor, { f: r.floor }));
  }
  if (r.land_area) parts.push(fmt(d.card.land, { n: String(r.land_area).replace(".", ",") }));
  return parts.join(" · ");
}

/** "65 000 € · 1 250 €/m²" / "450 €/lună" */
function priceLine(r: CardRow, d: Dict): string {
  if (isRent(r.offer_type)) return `${num(r.price)} ${unit(r, d)}`;
  return r.price_per_m2 ? `${num(r.price)} € · ${num(r.price_per_m2)} ${d.card.perM2}` : `${num(r.price)} €`;
}

/** The verdict sentence, or null when a signal says it instead (suspiciously cheap). */
export function verdictLine(r: CardRow, d: Dict, signals: Signal[]): string | null {
  if (signals.includes("suspicious_cheap")) return null;
  const whatSimilar = r.kind_group === "houses" ? d.card.similar.houses : d.card.similar.apartments;
  const pct = r.sim_diff_pct === null ? "" : String(Math.round(Math.abs(r.sim_diff_pct)));
  if (r.verdict === "under") return fmt(d.card.under, { pct, what: whatSimilar });
  if (r.verdict === "fair") return fmt(d.card.fair, { what: whatSimilar });
  if (r.verdict === "over") return fmt(d.card.over, { pct, what: whatSimilar });
  return d.card.none;
}

function typicalLine(r: CardRow, d: Dict, lang: Lang): string | null {
  if (r.sim_median === null || r.sim_n === null || !r.sim_scope) return null;
  const price = isRent(r.offer_type) ? `${num(r.sim_median)} ${unit(r, d)}` : `${num(r.sim_median)} ${d.card.perM2}`;
  return fmt(d.card.typical, {
    price, n: r.sim_n, ads: plural(lang, r.sim_n, d.card.ads), scope: d.card.scope[r.sim_scope],
  });
}

/** How long a listing has been on the market: "47 de zile", from a year on "peste 5 ani". */
export function marketTime(days: number, d: Dict, lang: Lang): string {
  if (days < 365) return fmt(d.card.timeDays, { n: days, days: plural(lang, days, d.card.days) });
  const years = Math.floor(days / 365);
  return fmt(d.card.timeYears, { n: years, years: plural(lang, years, d.card.years) });
}

function factLines(r: CardRow, d: Dict, lang: Lang): string[] {
  const out: string[] = [];
  if (!r.active) out.push(d.card.inactive);
  const time: string[] = [];
  if (r.days !== null) {
    time.push(r.days === 0 ? d.card.postedToday : fmt(d.card.onMarket, { time: marketTime(r.days, d, lang) }));
  }
  if (r.drops > 0) {
    const amount = `${num(r.drop_total)} €`;
    time.push(r.drops === 1
      ? fmt(d.card.droppedOnce, { amount })
      : fmt(d.card.droppedN, { n: r.drops, times: plural(lang, r.drops, d.card.times), amount }));
  }
  if (time.length) out.push(time.join(" · "));
  if (r.repost_count > 0) {
    const n = r.repost_count + 1;
    out.push(fmt(d.card.copies, { n, times: plural(lang, n, d.card.times) }));
  }
  if (r.kind_group === "apartments" && r.floor !== null) {
    if (r.floor === 1) out.push(d.card.groundFloor);
    else if (r.total_floors && r.total_floors > 1 && r.floor === r.total_floors) out.push(d.card.topFloor);
  }
  return out.map((x) => `• ${x}`);
}

/** An alternative this far under similar ones gets ⚠ (same line as "cheap_new" and the search list). */
export const ALT_WARN_PCT = -30;

/**
 * "1. Apartament cu 2 camere, Botanica, 50 m² – 300 €/lună (cu 50 € mai ieftin)". The difference is
 * against the listing on the card: the price for rents, the €/m² for sales (a bigger flat can cost
 * more in total and still be cheaper per m²).
 */
function similarLine(i: number, r: CardRow, base: CardRow, d: Dict, lang: Lang): string {
  const label = [what(r, d, lang), zoneName(r.zone, d), r.m2 ? `${num(r.m2)} ${d.card.m2}` : null].filter(Boolean).join(", ");
  const rent = isRent(r.offer_type);
  const perM2 = !rent && r.price_per_m2 ? ` · ${num(r.price_per_m2)} ${d.card.perM2}` : "";
  const diff = rent ? base.price - r.price
    : base.price_per_m2 && r.price_per_m2 ? base.price_per_m2 - r.price_per_m2 : null;
  const by = diff !== null && diff > 0
    ? ` (${fmt(d.card.cheaperBy, { diff: `${num(Math.round(diff))} ${rent ? "€" : d.card.perM2}` })})` : "";
  const warn = r.sim_diff_pct !== null && r.sim_diff_pct <= ALT_WARN_PCT ? "⚠ " : "";
  return `${warn}${i + 1}. <a href="${listingUrl(r.id)}">${esc(label)}</a> – ${num(r.price)} ${unit(r, d)}${perM2}${by}`;
}

/** Colour marks for a quick read: good, fair, too expensive. */
export const VERDICT_MARK: Record<string, string> = { under: "🟢", fair: "🟡", over: "🔴" };

/** The whole card (Telegram HTML), headline → price → verdict → warnings → facts → cheaper similar. */
export function cardText(r: CardRow, similar: CardRow[], d: Dict, lang: Lang): string {
  const signals = signalsOf(r);
  const blocks: string[][] = [];
  const head = [`<b>${esc(headline(r, d, lang))}</b>`, sizeLine(r, d), `<b>${priceLine(r, d)}</b>`].filter(Boolean);
  if (r.was_copy) head.push(`<i>${d.card.wasCopy}</i>`);
  if (r.estimate) head.push(`<i>${d.card.estimate}</i>`);
  blocks.push(head);
  const verdict = verdictLine(r, d, signals);
  const typical = typicalLine(r, d, lang);
  const mark = r.verdict && verdict ? VERDICT_MARK[r.verdict] : null;
  blocks.push([verdict ? `<b>${mark ? `${mark} ` : ""}${verdict}</b>` : null, typical].filter((x): x is string => !!x));
  blocks.push(warningLines(r, d));
  blocks.push(factLines(r, d, lang));
  if (similar.length) blocks.push([d.card.cheaper, ...similar.map((s, i) => similarLine(i, s, r, d, lang))]);
  return blocks.filter((b) => b.length).map((b) => b.join("\n")).join("\n\n");
}

/** [Trimite cuiva] [Analiza completă] / [Anunțul original] */
export function cardButtons(r: CardRow, d: Dict, lang: Lang): InlineKeyboard {
  const verdict = verdictLine(r, d, signalsOf(r));
  const shareText = [headline(r, d, lang), verdict].filter(Boolean).join(" · ");
  // An estimate has no page on the site yet: share the original ad instead.
  const target = r.estimate ? r.link : listingUrl(r.id);
  const share = `https://t.me/share/url?url=${encodeURIComponent(target)}&text=${encodeURIComponent(shareText)}`;
  const kb = new InlineKeyboard().url(d.card.share, share);
  if (!r.estimate) kb.url(d.card.full, listingUrl(r.id));
  return kb.row().url(d.card.original, r.link);
}
