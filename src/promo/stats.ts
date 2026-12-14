// The weekly Facebook summary: followers, clicks on our tracked links, the Page's
// posts. At most ~15 lines, Romanian, "n/a" wherever Facebook doesn't answer.
//   npm run fb:stats          prints it (reads only)
//   npm run fb:stats -- --send   also sends it to the admin chat via the bot
// GET /cron/fb-weekly sends it every Monday at 08:00 Chișinău; GET /cron/fb-snapshot
// stores the follower count once a day (fb_daily).
import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { chisinauDate } from "../telegram/channel.js";
import { followers, graphFromEnv, postTotals, type Graph } from "./fbGraph.js";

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

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const dm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** "fb-preturimici-1412" → { where: "preturimici", ddmm: "1412" }; anything else → { where: src }. */
export function splitSrc(src: string): { where: string; ddmm?: string } {
  const m = /^fb-([a-z0-9-]+)-(\d{4})$/.exec(src);
  return m ? { where: m[1]!, ddmm: m[2] } : { where: src };
}
const whereLabel = (w: string) => (w === "page" ? "pagină" : w === "reply" ? "răspunsuri" : w);

type Clicks = { total: number; bySrc: { src: string; n: number }[]; listings: { id: number; zone: string | null; price: number | null; n: number }[] };

async function clicks(db: Pool): Promise<Clicks> {
  const since = `now() - interval '${WEEK_DAYS} days'`;
  // One after the other: the CLI runs on a single client (pg rejects overlapping queries there).
  const bySrc = await db.query(`SELECT src, count(*)::int AS n FROM promo_click WHERE created_at >= ${since} GROUP BY src ORDER BY n DESC, src`);
  const listings = await db.query(
    `SELECT c.listing_id AS id, l.zone, round(l.price)::int AS price, count(*)::int AS n
     FROM promo_click c LEFT JOIN listing l ON l.id = c.listing_id
     WHERE c.created_at >= ${since}
     GROUP BY c.listing_id, l.zone, l.price ORDER BY n DESC, c.listing_id DESC LIMIT 3`,
  );
  return { total: bySrc.rows.reduce((s, r) => s + r.n, 0), bySrc: bySrc.rows, listings: listings.rows };
}

/** Follower count now (live, else the latest stored) and its change against 7 days ago (or the oldest row since). */
async function followerLine(db: Pool, g: Graph | null, today: string): Promise<string> {
  const live = await followers(g);
  const rows = (await db.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date, followers FROM fb_daily
     WHERE date >= $1::date - $2::int ORDER BY date`,
    [today, WEEK_DAYS],
  )).rows as { date: string; followers: number }[];
  const now = live ?? rows.at(-1)?.followers ?? null;
  if (now === null) return "Urmăritori: n/a";
  const first = rows[0];
  if (!first || first.date === today) return `Urmăritori: ${num(now)} (schimbarea apare după prima săptămână de date)`;
  return `Urmăritori: ${num(now)} (${signed(now - first.followers)} față de ${dm(first.date)})`;
}

/** The summary text, ≤ 15 lines. Never throws for Facebook errors (they become "n/a"). */
export async function weeklySummary(db: Pool, g: Graph | null, now = new Date()): Promise<string> {
  const today = chisinauDate(now);
  const from = chisinauDate(new Date(now.getTime() - (WEEK_DAYS - 1) * 86_400_000));
  const posts = postTotals(g, new Date(now.getTime() - WEEK_DAYS * 86_400_000)); // Facebook, in parallel
  const fLine = await followerLine(db, g, today);
  const c = await clicks(db);

  const byWhere = new Map<string, number>();
  for (const r of c.bySrc) {
    const w = splitSrc(r.src).where;
    byWhere.set(w, (byWhere.get(w) ?? 0) + r.n);
  }
  const perWhere = [...byWhere].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${whereLabel(w)} ${n}`).join(", ");
  // A "post" is one tracked link set: the Page or a group on a given day (replies aren't posts).
  const topPosts = c.bySrc.filter((r) => splitSrc(r.src).where !== "reply").slice(0, 3);

  const lines = [
    `Facebook, ultimele ${WEEK_DAYS} zile (${dm(from)}-${dm(today)})`,
    fLine,
    `Clickuri pe linkuri: ${c.total}${perWhere ? ` (${perWhere})` : ""}`,
  ];
  if (topPosts.length) {
    lines.push("Top postări după clickuri:");
    topPosts.forEach((r, i) => {
      const s = splitSrc(r.src);
      lines.push(`${i + 1}. ${whereLabel(s.where)}${s.ddmm ? `, ${s.ddmm.slice(0, 2)}.${s.ddmm.slice(2)}` : ""}: ${r.n}`);
    });
  }
  if (c.listings.length) {
    lines.push("Top anunțuri:");
    c.listings.forEach((l, i) => {
      const what = [l.zone, l.price !== null ? `${num(l.price)} €` : null].filter(Boolean).join(", ");
      lines.push(`${i + 1}. #${l.id}${what ? ` ${what}` : ""}: ${l.n} clickuri`);
    });
  }
  const p = await posts;
  lines.push(p
    ? `Postări pe pagină: ${p.posts}, reacții ${num(p.reactions)}, comentarii ${num(p.comments)}, distribuiri ${num(p.shares)}`
    : "Postări pe pagină: n/a");
  lines.push(`Vizualizări postări: ${p?.views != null ? num(p.views) : "n/a"}`);
  return lines.join("\n");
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
