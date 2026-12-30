// npm run fb:reply "Botanica 2 camere 400": a short comment to answer someone on
// Facebook, with 2-3 listings checked live and tracked links (src=fb-reply-<ddmm>).
// Prints "nimic potrivit" when nothing fits. Reads the database; afterwards it logs
// the request (fb_reply_query, 028) best-effort: a failed log never fails the run.
//   npm run fb:reply -- --variant scurt "Botanica 2 camere 400"   links end in -scurt
import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { staleSql } from "../api/listingFilters.js";
import { verifyAd, type Verified } from "../api/verify.js";
import { chisinauDate } from "../telegram/channel.js";
import { readSearch } from "../telegram/intent.js";
import { HOUSING_TYPE, maxPrice, STUDIO, STUDIO_SQL, zoneNames, type SearchState } from "../telegram/search.js";
import { takeVariant, trackedUrl } from "./links.js";
import { pickVerified, type CheckLog, type Pick, type VerifyFn } from "./pick.js";
import { roomsWord, textProblems } from "./text.js";

export const NOTHING = "nimic potrivit";
const MAX = 3;
/** Deeper than this % under similar listings looks like bait: shown after the rest. */
export const BELIEVABLE_PCT = 45;

const OFFER: Record<SearchState["svc"], { offer: string; kinds: string[]; unit: string }> = {
  r: { offer: "De închiriat lunar", kinds: ["apartment", "room"], unit: " €/lună" },
  d: { offer: "De închiriat pe zi", kinds: ["apartment", "room"], unit: " €/zi" },
  s: { offer: "Vând", kinds: ["apartment", "room"], unit: " €" },
  h: { offer: "Vând", kinds: ["house", "duplex", "townhouse"], unit: " €" },
};

/**
 * Listings that fit the request, best first: fresh before old (staleSql), a good
 * price before the rest (most under similar ones first), then newest.
 */
export async function replyCandidates(db: Pool, s: SearchState, limit = 20): Promise<Pick[]> {
  const o = OFFER[s.svc];
  const params: unknown[] = [o.offer, o.kinds];
  const where = ["c.canonical_id IS NULL", "c.active", "c.city = 'Chișinău'", "c.offer_type = $1", "c.property_kind = ANY($2)"];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (s.zones) add("c.zone = ANY(?)", zoneNames(s.zones));
  if (s.rooms === STUDIO) where.push(STUDIO_SQL("c."));
  else if (s.rooms) {
    where.push("c.property_kind = 'apartment'", "NOT coalesce(c.studio, false)");
    if (s.rooms >= 4) where.push("c.rooms >= 4");
    else add("c.rooms = ?", s.rooms);
  }
  if (s.build) add("c.housing_type = ?", HOUSING_TYPE[s.build]);
  const max = maxPrice(s);
  if (max) add("c.price <= ?", max);
  if (s.min) add("c.price >= ?", s.min);
  params.push(limit);
  const r = await db.query(
    `SELECT c.id, c.zone, c.rooms, coalesce(c.studio, false) AS studio, c.m2::float AS m2, c.price::float AS price,
       c.sim_median::float AS sim_median, c.sim_diff_pct::float AS sim_diff_pct,
       round(c.sim_median - c.price)::float AS sim_saving, c.floor, c.total_floors, c.housing_type, c.street,
       coalesce(c.images, '{}') AS images, c.link, c.property_kind, c.offer_type
     FROM listing_card c WHERE ${where.join(" AND ")}
     ORDER BY ${staleSql("c.")},
       -- Believable deals first (10-45% under similar ones); deeper "deals" are often
       -- another class of flat or bait, so they come after the fair-priced ones.
       CASE WHEN c.sim_diff_pct BETWEEN -${BELIEVABLE_PCT} AND -10 THEN 0
            WHEN c.sim_diff_pct IS NULL OR c.sim_diff_pct > -10 THEN 1 ELSE 2 END,
       c.sim_diff_pct ASC NULLS LAST, c.first_seen DESC NULLS LAST, c.id DESC
     LIMIT $${params.length}`,
    params,
  );
  return r.rows;
}

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const HOUSE_WORD: Record<string, string> = { house: "casă", duplex: "duplex", townhouse: "townhouse" };
/** An "O cameră" ad is a garsonieră, as the bot calls it. */
const kindWord = (p: Pick) =>
  p.property_kind === "room" ? "garsonieră" : p.property_kind === "apartment" ? roomsWord(p) : HOUSE_WORD[p.property_kind] ?? "casă";

/** Listings with the same zone, rooms and price are usually one agency's copies: keep one. */
export function distinct(cands: Pick[]): Pick[] {
  const seen = new Set<string>();
  return cands.filter((c) => {
    const k = `${c.zone}|${c.property_kind}|${c.rooms}|${c.price}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The comment: a short greeting, one line per listing with its tracked link, a closing line. */
export function replyText(picks: Pick[], s: SearchState, day: string, variant?: string | null): string {
  const unit = OFFER[s.svc].unit;
  const lines = picks.map((p, i) => {
    const under = p.sim_diff_pct !== null && p.sim_diff_pct <= -10 ? `, cu ${Math.round(-p.sim_diff_pct)}% sub prețul obișnuit` : "";
    return `${i + 1}. ${p.zone}, ${kindWord(p)}, ${num(p.m2)} m², ${num(p.price)}${unit}${under}: ${trackedUrl(p.id, "reply", day, variant)}`;
  });
  return [
    picks.length === 1
      ? "Bună ziua, am găsit o variantă potrivită, verificată azi:"
      : "Bună ziua, uitați câteva variante potrivite, verificate azi:",
    ...lines,
    "Dacă vreți și altă zonă sau alt buget, scrieți și mai căutăm.",
  ].join("\n");
}

export type ReplyOptions = { day: string; verify: VerifyFn; log?: CheckLog; variant?: string | null };
export type ReplyResult = { text: string; search: SearchState | null; results: number };

/** The reply for a free-text request (or NOTHING), with what was read and how many listings came back. */
export async function replyFor(db: Pool, text: string, o: ReplyOptions): Promise<ReplyResult> {
  const s = readSearch(text)?.state ?? null;
  if (!s) return { text: NOTHING, search: null, results: 0 };
  const cands = await replyCandidates(db, s);
  // A single room is fine when they asked for a garsonieră ("O cameră" ads count as studios).
  const ok = (v: Verified) => v.active && v.sameAsDb && (!v.isRoom || s.rooms === STUDIO);
  const picks = await pickVerified(distinct(cands), o.verify, MAX, new Map(), o.log, ok);
  if (!picks.length) return { text: NOTHING, search: s, results: 0 };
  const reply = replyText(picks, s, o.day, o.variant);
  const bad = textProblems(reply);
  if (bad.length) throw new Error(`reply text: ${bad.join(", ")}`);
  return { text: reply, search: s, results: picks.length };
}

/** The reply for a free-text request, or NOTHING. */
export async function buildReply(db: Pool, text: string, o: ReplyOptions): Promise<string> {
  return (await replyFor(db, text, o)).text;
}

export type QueryLogRow = {
  query: string; svc: string | null; zones: string[] | null; rooms: number | null;
  max_price: number | null; results: number; variant: string | null;
};

/** The fb_reply_query row for a run. */
export function queryLogRow(query: string, r: ReplyResult, variant: string | null = null): QueryLogRow {
  const s = r.search;
  return {
    query: query.slice(0, 500),
    svc: s?.svc ?? null,
    zones: s && s.zones ? zoneNames(s.zones) : null,
    rooms: s ? s.rooms : null,
    max_price: s ? (maxPrice(s) ?? null) : null,
    results: r.results,
    variant,
  };
}

/** Saves the run in fb_reply_query. Best-effort: false (and a note on stderr) when the database refuses. */
export async function logReplyQuery(db: Pool, row: QueryLogRow): Promise<boolean> {
  try {
    await db.query(
      `INSERT INTO fb_reply_query (query, svc, zones, rooms, max_price, results, variant)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [row.query, row.svc, row.zones, row.rooms, row.max_price, row.results, row.variant],
    );
    return true;
  } catch (err: any) {
    console.error(`fb:reply: query not logged (${err?.message ?? err})`);
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const usage = 'Usage: npm run fb:reply [-- --variant scurt] "Botanica 2 camere 400"';
  let args: { rest: string[]; variant: string | null };
  try {
    args = takeVariant(process.argv.slice(2));
  } catch (err: any) {
    console.error(`fb:reply: ${err.message}\n${usage}`);
    process.exit(1);
  }
  const text = args.rest.join(" ").trim();
  if (!text) {
    console.error(usage);
    process.exit(1);
  }
  const { DB } = await import("../db/db.js");
  const client = await DB.connect();
  await client.query("BEGIN TRANSACTION READ ONLY");
  let result: ReplyResult | null = null;
  try {
    result = await replyFor(client as unknown as Pool, text, {
      day: chisinauDate(), verify: verifyAd, variant: args.variant, log: (id, res) => console.error(`  check ${id}: ${res}`),
    });
    console.log(result.text);
  } catch (err: any) {
    console.error(`fb:reply: ${err?.message ?? err}`);
    process.exitCode = 1;
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
  // After the read-only transaction, on its own connection; never changes the exit code.
  if (result) await logReplyQuery(DB, queryLogRow(text, result, args.variant));
  await DB.end().catch(() => {});
}
