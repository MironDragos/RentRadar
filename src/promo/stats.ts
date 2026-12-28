// The weekly Facebook summary, follower-first (the goal is growing the Page): followers
// now, new this week and per day (fb_daily), the Page's week from Insights (new follows,
// reach, interactions) and each post's reach and interactions; then Telegram channel
// subscribers, clicks on our tracked links (by channel, group and variant), group posts
// logged with fb:log, fb:reply requests. At most 25 lines, Romanian, "n/a" wherever
// Facebook doesn't answer or a table from migration 028 isn't there yet.
//   npm run fb:stats          prints it (reads only)
//   npm run fb:stats -- --send   also sends it to the admin chat via the bot
// GET /cron/fb-weekly sends it every Monday at 08:00 Chișinău; GET /cron/fb-snapshot
// stores the follower count (fb_daily) and the channel's subscribers (tg_channel_daily) once a day.
import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { Api } from "grammy";
import type { Pool } from "pg";
import { chisinauDate } from "../telegram/channel.js";
import { channelSubscribers } from "../telegram/stats.js";
import {
  followers, graphFromEnv, interactions, pageWeek, postTotals, weekPosts, type Graph, type PageWeek, type PostWeek,
} from "./fbGraph.js";

export const WEEK_DAYS = 7;

/** TELEGRAM_ADMIN_CHAT_ID, or the bot's ADMIN_CHAT_ID (the same owner chat). */
export const adminChat = (env = process.env) => env.TELEGRAM_ADMIN_CHAT_ID?.trim() || env.ADMIN_CHAT_ID?.trim() || null;

/** Stores today's follower count (one row per Chișinău day, the last call wins). */
export async function snapshotFollowers(db: Pool, g: Graph | null, day: string): Promise<number | null> {
  const n = await followers(g);
  if (n === null) return null;
  await db.query(
    `INSERT INTO fb_daily (date, followers) VALUES ($1, $2)
     ON CONFLICT (date) DO UPDATE SET followers = EXCLUDED.followers, created_at = now()`,
    [day, n],
  );
  return n;
}

/** Stores today's Telegram channel subscriber count (tg_channel_daily, 028); null when Telegram didn't answer. */
export async function snapshotSubscribers(db: Pool, api: Api, day: string): Promise<number | null> {
  const n = await channelSubscribers(api);
  if (n === null) return null;
  await db.query(
    `INSERT INTO tg_channel_daily (date, subscribers) VALUES ($1, $2)
     ON CONFLICT (date) DO UPDATE SET subscribers = EXCLUDED.subscribers, created_at = now()`,
    [day, n],
  );
  return n;
}

/** True when the table exists (028 is applied by hand; never an error, so a read-only transaction survives). */
async function hasTable(db: Pool, name: string): Promise<boolean> {
  return (await db.query("SELECT to_regclass($1) IS NOT NULL AS ok", [`public.${name}`])).rows[0]?.ok === true;
}

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const dm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export type Channel = "page" | "group" | "reply";
export type SrcParts = { where: string; ddmm?: string; variant?: string; channel?: Channel };

/**
 * "fb-preturimici-1412" → { where: "preturimici", ddmm: "1412", channel: "group" };
 * "fb-preturimici-1712-lista" → also variant "lista"; anything else → { where: src }.
 */
export function splitSrc(src: string): SrcParts {
  const m = /^fb-([a-z0-9-]+?)-(\d{4})(?:-([a-z][a-z0-9]{0,19}))?$/.exec(src);
  if (!m) return { where: src };
  const where = m[1]!;
  const channel: Channel = where === "page" ? "page" : where === "reply" ? "reply" : "group";
  return m[3] ? { where, ddmm: m[2], variant: m[3], channel } : { where, ddmm: m[2], channel };
}
const whereLabel = (w: string) => (w === "page" ? "pagină" : w === "reply" ? "răspunsuri" : w);

export type Breakdown = { channel: Channel | null; where: string; variant: string | null; n: number };

/** Clicks per channel, group and variant (all days together), most first. */
export function clickBreakdown(bySrc: { src: string; n: number }[]): Breakdown[] {
  const m = new Map<string, Breakdown>();
  for (const r of bySrc) {
    const s = splitSrc(r.src);
    const k = `${s.where}|${s.variant ?? ""}`;
    const b = m.get(k) ?? { channel: s.channel ?? null, where: s.where, variant: s.variant ?? null, n: 0 };
    b.n += r.n;
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.where.localeCompare(b.where) || (a.variant ?? "").localeCompare(b.variant ?? ""));
}

const label = (where: string, variant: string | null) => `${whereLabel(where)}${variant ? `/${variant}` : ""}`;

export type GroupPost = { group_slug: string; variant: string | null; views: number | null };
export type PostStat = { group: string; variant: string | null; posts: number; views: number | null; clicks: number; per100: number | null };

/**
 * Group posts logged with fb:log, per group and variant, with the clicks on links tagged
 * fb-<group>-<ddmm>[-<variant>]. per100 = clicks per 100 views (null without views).
 */
export function postStats(posts: GroupPost[], bySrc: { src: string; n: number }[]): PostStat[] {
  const clicks = clickBreakdown(bySrc);
  const m = new Map<string, PostStat>();
  for (const p of posts) {
    const k = `${p.group_slug}|${p.variant ?? ""}`;
    const s = m.get(k) ?? { group: p.group_slug, variant: p.variant, posts: 0, views: null, clicks: 0, per100: null };
    s.posts++;
    if (p.views !== null) s.views = (s.views ?? 0) + p.views;
    m.set(k, s);
  }
  for (const s of m.values()) {
    s.clicks = clicks.filter((c) => c.channel === "group" && c.where === s.group && c.variant === s.variant).reduce((t, c) => t + c.n, 0);
    s.per100 = s.views ? Math.round((s.clicks * 1000) / s.views) / 10 : null;
  }
  return [...m.values()].sort((a, b) => b.clicks - a.clicks || b.posts - a.posts || a.group.localeCompare(b.group));
}

/** "0,4" (Romanian decimal comma). */
const dec = (n: number) => String(n).replace(".", ",");

export const postLine = (p: PostStat) =>
  `- ${label(p.group, p.variant)}: ${p.posts} ${p.posts === 1 ? "postare" : "postări"}, ` +
  `${p.views !== null ? `${num(p.views)} vizualizări` : "vizualizări n/a"}, ${p.clicks} clickuri` +
  (p.per100 !== null ? `, ${dec(p.per100)} la 100 vizualizări` : "");

type Clicks = { total: number; buttons: number; bySrc: { src: string; n: number }[]; listings: { id: number; zone: string | null; price: number | null; n: number }[] };

/** Clicks since WEEK_DAYS before `now` (the summary's own clock, not the database's: tests pin it). */
async function clicks(db: Pool, now: Date): Promise<Clicks> {
  const inWeek = (col: string) => `${col} >= $1::timestamptz - make_interval(days => ${WEEK_DAYS})`;
  // One after the other: the CLI runs on a single client (pg rejects overlapping queries there).
  const bySrc = await db.query(`SELECT src, count(*)::int AS n FROM promo_click WHERE ${inWeek("created_at")} GROUP BY src ORDER BY n DESC, src`, [now]);
  const listings = await db.query(
    `SELECT c.listing_id AS id, l.zone, round(l.price)::int AS price, count(*)::int AS n
     FROM promo_click c LEFT JOIN listing l ON l.id = c.listing_id
     WHERE ${inWeek("c.created_at")} AND c.src NOT LIKE 'buton-%'
     GROUP BY c.listing_id, l.zone, l.price ORDER BY n DESC, c.listing_id DESC LIMIT 3`,
    [now],
  );
  // "buton-…" rows are presses on the site's Facebook button, not visits.
  const all = bySrc.rows as Clicks["bySrc"];
  const isButton = (src: string) => src.startsWith("buton-");
  const sum = (rows: Clicks["bySrc"]) => rows.reduce((s, r) => s + r.n, 0);
  const visits = all.filter((r) => !isButton(r.src));
  return { total: sum(visits), buttons: sum(all.filter((r) => isButton(r.src))), bySrc: visits, listings: listings.rows };
}

/** "312 (+22 față de 07.12)" (or "312 abonați (...)" with a unit): now against the first row of the window, if older than today. */
export function deltaText(now: number, rows: { date: string; n: number }[], today: string, unit = ""): string {
  const first = rows[0];
  const head = `${num(now)}${unit ? ` ${unit}` : ""}`;
  if (!first || first.date === today) return `${head} (schimbarea apare după prima săptămână de date)`;
  return `${head} (${signed(now - first.n)} față de ${dm(first.date)})`;
}

type DayCount = { date: string; n: number };

/** The stored rows with today's live count in place of (or after) today's row. */
export function withLive(rows: DayCount[], live: number | null, today: string): DayCount[] {
  if (live === null) return rows;
  return [...rows.filter((r) => r.date !== today), { date: today, n: live }];
}

/** Change from each row to the next: "10.12 +3" is the change since the row before 10.12. */
export function dailyDeltas(rows: DayCount[]): { date: string; delta: number }[] {
  return rows.slice(1).map((r, i) => ({ date: r.date, delta: r.n - rows[i]!.n }));
}

/** "Pe zile: 09.12 +2, 10.12 0, 11.12 +1" (the last 7 changes), or null with fewer than 2 rows. */
export function perDayLine(rows: DayCount[]): string | null {
  const d = dailyDeltas(rows).slice(-WEEK_DAYS);
  return d.length ? `Pe zile: ${d.map((x) => `${dm(x.date)} ${x.delta ? signed(x.delta) : "0"}`).join(", ")}` : null;
}

/** Followers now (live, else the latest stored), the week's change, and the change per day. */
async function followerLines(db: Pool, g: Graph | null, today: string): Promise<string[]> {
  const live = await followers(g);
  const stored = (await db.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date, followers AS n FROM fb_daily
     WHERE date >= $1::date - $2::int AND date <= $1::date ORDER BY date`,
    [today, WEEK_DAYS],
  )).rows as DayCount[];
  const rows = withLive(stored, live, today);
  const now = rows.at(-1)?.n ?? null;
  if (now === null) return ["Urmăritori pagină: n/a"];
  const perDay = perDayLine(rows);
  return [`Urmăritori pagină: ${deltaText(now, rows, today)}`, ...(perDay ? [perDay] : [])];
}

const orNA = (n: number | null) => (n === null ? "n/a" : num(n));

/** "Insights: urmăriri noi 25, dezabonări 3, acoperire 1 200, vizualizări 3 400, interacțiuni 80", or null when nothing answered. */
export function insightsLine(w: PageWeek | null): string | null {
  if (!w || Object.values(w).every((v) => v === null)) return null;
  return `Insights: urmăriri noi ${orNA(w.follows)}, dezabonări ${orNA(w.unfollows)}, acoperire ${orNA(w.reach)}, ` +
    `vizualizări ${orNA(w.views)}, interacțiuni ${orNA(w.engagements)}`;
}

/** Most single-post lines in the summary. */
const MAX_PAGE_POSTS = 3;

/** The Page's posts this week: one total line, then the best posts by reach (else by interactions). */
export function pagePostLines(posts: PostWeek[] | null): string[] {
  if (!posts) return ["Postări pe pagină: n/a"];
  const t = postTotals(posts);
  const head = `Postări pe pagină: ${t.posts}, acoperire ${orNA(t.reach)}, interacțiuni ${num(t.reactions + t.comments + t.shares)} ` +
    `(reacții ${num(t.reactions)}, comentarii ${num(t.comments)}, distribuiri ${num(t.shares)})`;
  const best = [...posts]
    .sort((a, b) => (b.reach ?? -1) - (a.reach ?? -1) || interactions(b) - interactions(a) || b.created.localeCompare(a.created))
    .slice(0, MAX_PAGE_POSTS);
  return [head, ...best.map((p, i) => {
    const when = p.created ? `${p.created.slice(8, 10)}.${p.created.slice(5, 7)}` : "?";
    const title = p.title ? ` „${p.title}”` : "";
    return `${i + 1}. ${when}${title}: acoperire ${orNA(p.reach)}, interacțiuni ${num(interactions(p))}` +
      (p.clicks !== null ? `, clickuri ${num(p.clicks)}` : "");
  })];
}

/** The channel's subscribers (latest stored row) and their change over the week. */
async function subscriberLine(db: Pool, today: string): Promise<string> {
  if (!(await hasTable(db, "tg_channel_daily"))) return "Canal Telegram: n/a";
  const rows = (await db.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date, subscribers AS n FROM tg_channel_daily
     WHERE date >= $1::date - $2::int AND date <= $1::date ORDER BY date`,
    [today, WEEK_DAYS],
  )).rows as { date: string; n: number }[];
  const now = rows.at(-1)?.n;
  return now === undefined ? "Canal Telegram: n/a" : `Canal Telegram: ${deltaText(now, rows, today, "abonați")}`;
}

/** Group posts logged with fb:log in the window [from, today]; null without the table. */
async function groupPosts(db: Pool, from: string, today: string): Promise<GroupPost[] | null> {
  if (!(await hasTable(db, "fb_group_post"))) return null;
  return (await db.query(
    `SELECT group_slug, variant, views FROM fb_group_post WHERE posted_on BETWEEN $1::date AND $2::date ORDER BY posted_on, id`,
    [from, today],
  )).rows;
}

/** fb:reply runs this week: all, and how many found nothing; null without the table. */
async function replyQueries(db: Pool, now: Date): Promise<{ n: number; empty: number } | null> {
  if (!(await hasTable(db, "fb_reply_query"))) return null;
  return (await db.query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE results = 0)::int AS empty
     FROM fb_reply_query WHERE created_at >= $2::timestamptz - make_interval(days => $1)`,
    [WEEK_DAYS, now],
  )).rows[0];
}

/** The summary never runs longer than this (a Telegram message read on a phone). */
export const MAX_LINES = 25;

/** Most group/variant lines in the summary. */
const MAX_POST_LINES = 5;

/** The summary text, at most MAX_LINES lines. Never throws for Facebook errors (they become "n/a"). */
export async function weeklySummary(db: Pool, g: Graph | null, now = new Date()): Promise<string> {
  const today = chisinauDate(now);
  const from = chisinauDate(new Date(now.getTime() - (WEEK_DAYS - 1) * 86_400_000));
  const weekAgo = new Date(now.getTime() - WEEK_DAYS * 86_400_000);
  // Facebook, in parallel with the database reads.
  const fbPosts = weekPosts(g, weekAgo);
  const fbWeek = pageWeek(g, weekAgo, now);
  const fLines = await followerLines(db, g, today);
  const tLine = await subscriberLine(db, today);
  const c = await clicks(db, now);
  const logged = await groupPosts(db, from, today);
  const queries = await replyQueries(db, now);

  const byWhere = new Map<string, number>();
  for (const r of c.bySrc) {
    const w = splitSrc(r.src).where;
    byWhere.set(w, (byWhere.get(w) ?? 0) + r.n);
  }
  const perWhere = [...byWhere].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${whereLabel(w)} ${n}`).join(", ");
  const breakdown = clickBreakdown(c.bySrc);
  // A "post" is one tracked link set: the Page or a group on a given day (replies aren't posts).
  const topPosts = c.bySrc.filter((r) => splitSrc(r.src).where !== "reply").slice(0, 3);

  const insights = insightsLine(await fbWeek);
  const lines = [
    `Facebook, ultimele ${WEEK_DAYS} zile (${dm(from)}-${dm(today)})`,
    ...fLines,
    ...(insights ? [insights] : []),
    ...pagePostLines(await fbPosts),
    tLine,
    `Clickuri pe linkuri: ${c.total}${perWhere ? ` (${perWhere})` : ""}`,
    ...(c.buttons ? [`Apăsări pe butonul de Facebook de pe site: ${c.buttons}`] : []),
  ];
  if (breakdown.some((b) => b.variant)) {
    lines.push(`Pe variante: ${breakdown.map((b) => `${label(b.where, b.variant)} ${b.n}`).join(", ")}`);
  }
  if (topPosts.length) {
    lines.push("Top postări după clickuri:");
    topPosts.forEach((r, i) => {
      const s = splitSrc(r.src);
      const when = s.ddmm ? `, ${s.ddmm.slice(0, 2)}.${s.ddmm.slice(2)}` : "";
      lines.push(`${i + 1}. ${whereLabel(s.where)}${when}${s.variant ? `, ${s.variant}` : ""}: ${r.n}`);
    });
  }
  if (logged?.length) {
    const stats = postStats(logged, c.bySrc);
    lines.push("Postări în grupuri (fb:log):");
    stats.slice(0, MAX_POST_LINES).forEach((p) => lines.push(postLine(p)));
    if (stats.length > MAX_POST_LINES) lines.push(`- încă ${stats.length - MAX_POST_LINES} grupuri/variante`);
  }
  if (queries) lines.push(`Cereri căutate cu fb:reply: ${queries.n}${queries.n ? `, fără rezultat ${queries.empty}` : ""}`);
  if (c.listings.length) {
    lines.push("Top anunțuri:");
    c.listings.forEach((l, i) => {
      const what = [l.zone, l.price !== null ? `${num(l.price)} €` : null].filter(Boolean).join(", ");
      lines.push(`${i + 1}. #${l.id}${what ? ` ${what}` : ""}: ${l.n} clickuri`);
    });
  }
  return lines.slice(0, MAX_LINES).join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const send = process.argv.includes("--send");
  const { DB } = await import("../db/db.js");
  const client = await DB.connect();
  await client.query("BEGIN TRANSACTION READ ONLY");
  try {
    const text = await weeklySummary(client as unknown as Pool, graphFromEnv());
    console.log(text);
    if (send) {
      const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const chat = adminChat();
      if (!token || !chat) throw new Error("set TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_ID (or ADMIN_CHAT_ID) to send");
      const { Api } = await import("grammy");
      await new Api(token).sendMessage(chat, text, { link_preview_options: { is_disabled: true } });
      console.error("Sent to the admin chat.");
    }
  } catch (err: any) {
    // Not the error object: a Telegram error can carry the request URL with the token.
    console.error(`fb:stats: ${err?.description ?? err?.message ?? err}`);
    process.exitCode = 1;
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
    await DB.end();
  }
}
