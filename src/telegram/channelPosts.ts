// The channel's daily post, picked by the weekday in Chișinău:
//   Mon, Wed, Fri: 3 monthly rents · Tue: 3 flats for sale · Sat: the week in numbers · Thu, Sun: nothing.
// At most one post a day; when there isn't enough good material, nothing is posted.
//   GET /cron/channel                            (Vercel cron, 06:05 and 07:05 UTC; see src/api/cron.ts)
//   npm run channel:post                         (manual run; GitHub Actions workflow_dispatch)
//   npm run channel:post -- --dry-run --day mon  (prints that day's post; sends nothing, writes nothing)
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { Api, InputFile, InputMediaBuilder } from "grammy";
import type { Pool } from "pg";
import { FB_PAGE_URL } from "../config/facebook.js";
import { BOT_FROM_CHANNEL, channelId, chisinauDate, savePost, type ChannelPostKind } from "./channel.js";
import {
  findCandidates, firstChecked, pickChecked, roomsBucket, type Candidate, type CheckLog, type PostSvc, type Relaxed,
} from "./channelPicks.js";
import { coverPhoto, esc, listingUrl, num } from "./format.js";
import { plural, t } from "./i18n/index.js";
import { ZONES } from "./search.js";
import { liveCheck, type Verify } from "./verify.js";

const ro = t("ro");

export type Day = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const DAYS: readonly Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export type DailyKind = Extract<ChannelPostKind, "rent" | "sale" | "weekly">;

/** What goes out on each weekday; null: nothing (for now). */
export const PLAN: Record<Day, DailyKind | null> = {
  mon: "rent", tue: "sale", wed: "rent", thu: null, fri: "rent", sat: "weekly", sun: null,
};

/** The weekday of a Chișinău date ("2026-12-07" → "mon"). */
export const dayOf = (date: string): Day => DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!;

export const BOT_LINE = `Verifică orice anunț / Проверь любое объявление: <a href="${BOT_FROM_CHANNEL}">@RadarChirii_bot</a>`;
/** The last line of every daily post: our Facebook Page. */
export const FB_LINE = `Urmărește-ne pe Facebook / Мы в Facebook: <a href="${FB_PAGE_URL}">RentRadar Chirii Chișinău</a>`;

export const TITLES: Record<PostSvc, string> = {
  r: "3 chirii bune azi · 3 хорошие аренды сегодня",
  s: "3 apartamente bune de vânzare · 3 выгодные квартиры на продажу",
};

/** "garsonieră" / "1 cameră" / "2 camere" */
const roomsText = (r: Candidate) =>
  roomsBucket(r) === "studio" ? ro.card.studio.toLowerCase() : `${r.rooms} ${plural("ro", r.rooms!, ro.card.rooms)}`;

/** "Botanica · 2 camere · 54 m² · 420 €/lună (−24%)", linking to the listing's page on our site. */
export function listingLine(r: Candidate): string {
  const price = r.offer_type === "Vând" ? `${num(r.price)} €` : `${num(r.price)} €/lună`;
  const pct = `(−${Math.round(Math.abs(r.sim_diff_pct!))}%)`;
  const label = [r.zone, roomsText(r), `${num(r.m2!)} m²`, price].join(" · ");
  return `<a href="${listingUrl(r.id)}">${esc(label)} ${pct}</a>`;
}

/** The caption on the first photo of the media group. */
export function picksCaption(svc: PostSvc, picks: Candidate[]): string {
  return [`<b>${TITLES[svc]}</b>`, "", ...picks.map((p, i) => `${i + 1}. ${listingLine(p)}`), "", BOT_LINE, FB_LINE].join("\n");
}

// ── Saturday: the week in numbers ──

/** A sector's median this week and last; an arrow only with enough listings in both weeks. */
export type SectorWeek = { zone: string; rooms: 1 | 2; now: number; nowN: number; prev: number | null; prevN: number };
export const WEEKLY = {
  /** A sector is listed with at least this many listings this week. */
  minRow: 5,
  /** An arrow (or "=") only when both weeks have at least this many. */
  minArrow: 15,
  /** A change smaller than this, in %, is "=". */
  minChange: 3,
  /** Each rooms block needs at least this many sectors, or the post is skipped. */
  minSectors: 3,
} as const;

/**
 * Median monthly rent of 1- and 2-room flats per sector, over the flats on the
 * market this week (the 7 days before today) and the week before, each at the
 * price it had on the last day of that week. One row per apartment.
 */
export async function weeklyMedians(db: Pool, today: string): Promise<SectorWeek[]> {
  const r = await db.query(
    `WITH weeks(w, d0, d1) AS (VALUES (0, $1::date - 7, $1::date - 1), (1, $1::date - 14, $1::date - 8)),
     a AS (
       SELECT w.w, c.zone, c.rooms,
         coalesce(
           (SELECT h.new_price FROM price_history h WHERE h.property_id = c.id AND h.date_change <= w.d1
             ORDER BY h.date_change DESC, h.id DESC LIMIT 1),
           (SELECT h.old_price FROM price_history h WHERE h.property_id = c.id ORDER BY h.date_change, h.id LIMIT 1),
           c.price) AS p
       FROM weeks w JOIN listing_card c ON c.first_seen <= w.d1 AND coalesce(c.last_check, c.first_date) >= w.d0
       WHERE c.canonical_id IS NULL AND c.city = 'Chișinău' AND c.offer_type = 'De închiriat lunar'
         AND c.property_kind = 'apartment' AND c.rooms IN (1, 2) AND c.zone = ANY($2) AND c.price_per_m2 >= 4
     )
     SELECT zone, rooms, w, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY p)::float AS median
     FROM a GROUP BY zone, rooms, w`,
    [today, [...ZONES]],
  );
  const out: SectorWeek[] = [];
  for (const rooms of [1, 2] as const) {
    for (const zone of ZONES) {
      const now = r.rows.find((x) => x.zone === zone && x.rooms === rooms && x.w === 0);
      if (!now || now.n < WEEKLY.minRow) continue;
      const prev = r.rows.find((x) => x.zone === zone && x.rooms === rooms && x.w === 1);
      out.push({ zone, rooms, now: now.median, nowN: now.n, prev: prev?.median ?? null, prevN: prev?.n ?? 0 });
    }
  }
  return out;
}

/** "↑ 4%", "↓ 5%", "=", or "" when either week has too few listings. */
export function arrow(s: SectorWeek): string {
  if (s.prev === null || s.nowN < WEEKLY.minArrow || s.prevN < WEEKLY.minArrow || !s.prev) return "";
  const pct = Math.round(((s.now - s.prev) / s.prev) * 100);
  if (Math.abs(pct) < WEEKLY.minChange) return "=";
  return pct > 0 ? `↑ ${pct}%` : `↓ ${-pct}%`;
}

export function weeklyText(rows: SectorWeek[], record: Candidate | null): string | null {
  const block = (rooms: 1 | 2, head: string) => {
    const lines = rows.filter((x) => x.rooms === rooms)
      .map((x) => [`${x.zone}: ${num(x.now)} €`, arrow(x)].filter(Boolean).join(" "));
    return lines.length >= WEEKLY.minSectors ? [`<b>${head}</b>`, ...lines] : null;
  };
  const one = block(1, "1 cameră / 1 комната");
  const two = block(2, "2 camere / 2 комнаты");
  if (!one || !two) return null;
  const out = [
    "<b>Săptămâna în cifre / Неделя в цифрах</b>",
    "Chiria lunară tipică (mediana) în Chișinău, pe sectoare, față de săptămâna trecută.",
    "Типичная аренда (медиана) в Кишинёве по секторам, по сравнению с прошлой неделей.",
    "", ...one, "", ...two,
  ];
  if (record) out.push("", "<b>Recordul săptămânii / Рекорд недели</b>", listingLine(record));
  out.push("", BOT_LINE, FB_LINE);
  return out.join("\n");
}

// ── Building and sending ──

export type Post =
  | { kind: "rent" | "sale"; caption: string; photos: string[]; listingIds: number[]; relaxed: Relaxed }
  | { kind: "weekly"; text: string; listingIds: number[] };

/** The day's post, or the reason there is none. Reads only. */
export async function buildPost(
  db: Pool, kind: DailyKind, today: string, verify: Verify, onCheck?: CheckLog,
): Promise<{ post: Post } | { skip: string }> {
  if (kind === "weekly") {
    const rows = await weeklyMedians(db, today);
    const twoRooms = (await findCandidates(db, "r", today, { rooms: 2 })).sort((a, b) => a.price - b.price || a.id - b.id);
    const record = await firstChecked(twoRooms, verify, onCheck);
    const text = weeklyText(rows, record);
    if (!text) return { skip: `fewer than ${WEEKLY.minSectors} sectors with ${WEEKLY.minRow}+ listings in a rooms block` };
    return { post: { kind, text, listingIds: record ? [record.id] : [] } };
  }
  const svc: PostSvc = kind === "rent" ? "r" : "s";
  const cands = await findCandidates(db, svc, today);
  const pick = await pickChecked(cands, svc, verify, onCheck);
  if (!pick) return { skip: `fewer than 3 listings pass the rules (${cands.length} candidates before the live check)` };
  return {
    post: {
      kind, caption: picksCaption(svc, pick.picks), photos: pick.picks.map((p) => coverPhoto(p)!),
      listingIds: pick.picks.map((p) => p.id), relaxed: pick.relaxed,
    },
  };
}

/** Sends the post; returns the message_id (the first message of a media group). */
export async function sendPost(api: Api, chat: string, post: Post): Promise<number> {
  if (post.kind === "weekly") {
    const m = await api.sendMessage(chat, post.text, { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    return m.message_id;
  }
  const group = (files: (string | InputFile)[]) => files.map((f, i) =>
    InputMediaBuilder.photo(f, i === 0 ? { caption: post.caption, parse_mode: "HTML" } : {}));
  try {
    return (await api.sendMediaGroup(chat, group(post.photos)))[0]!.message_id;
  } catch (err: any) {
    // Telegram couldn't fetch a photo URL itself: download them and upload.
    console.warn("Sending photos by URL failed, uploading them:", err?.description ?? err?.message);
    const files = await Promise.all(post.photos.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`photo ${url}: HTTP ${res.status}`);
      return new InputFile(Buffer.from(await res.arrayBuffer()), "photo.jpg");
    }));
    return (await api.sendMediaGroup(chat, group(files)))[0]!.message_id;
  }
}

/** Whether a daily post already went out on this Chișinău day. */
export async function postedOn(db: Pool, day: string): Promise<boolean> {
  const r = await db.query(
    "SELECT 1 FROM tg_channel_post WHERE posted_on = $1 AND kind IN ('rent', 'sale', 'weekly') LIMIT 1", [day],
  );
  return r.rowCount! > 0;
}

export function preview(post: Post): string {
  if (post.kind === "weekly") return post.text;
  return [`[media group: ${post.photos.length} photos]`, ...post.photos.map((p) => `  ${p}`),
    `[variety rules relaxed: ${post.relaxed}]`, "[caption on the first photo:]", post.caption].join("\n");
}

export type RunOptions = { today: string; day: Day; dryRun: boolean; chat: string | null; verify: Verify; log?: (s: string) => void };
export type RunResult = { status: "posted" | "printed" | "skipped"; messageId?: number; reason?: string };

/**
 * One run: today's post (or the --day one in a dry run). api may be null in a dry run.
 * Used by `npm run channel:post` and by GET /cron/channel (src/api/cron.ts).
 */
export async function runChannelPost(db: Pool, api: Api | null, o: RunOptions): Promise<RunResult> {
  const log = o.log ?? console.log;
  const skip = (reason: string): RunResult => {
    log(reason);
    return { status: "skipped", reason };
  };
  const kind = PLAN[o.day];
  if (!kind) return skip(`${o.day}: no post on this day.`);
  if (!o.dryRun && await postedOn(db, o.today)) return skip(`${o.today}: already posted today.`);
  const built = await buildPost(db, kind, o.today, o.verify, (id, res) => log(`  live check ${id}: ${res}`));
  if ("skip" in built) return skip(`${o.day} (${kind}): nothing posted: ${built.skip}.`);
  if (o.dryRun) {
    log(`${o.day} (${kind}), dry run, not sent:\n`);
    log(preview(built.post));
    return { status: "printed" };
  }
  if (!api || !o.chat) throw new Error("runChannelPost needs the API and TELEGRAM_CHANNEL_ID to post");
  const messageId = await sendPost(api, o.chat, built.post);
  await savePost(db, { posted_on: o.today, kind, message_id: messageId, listing_ids: built.post.listingIds });
  log(`${o.today} (${kind}): posted as message ${messageId}, listings ${built.post.listingIds.join(", ") || "none"}.`);
  return { status: "posted", messageId };
}

/** --day mon|tue|wed|fri|sat (dry run only). */
export function parseArgs(argv: string[]): { dryRun: boolean; day: Day | null } | { error: string } {
  const dryRun = argv.includes("--dry-run");
  const i = argv.indexOf("--day");
  if (i < 0) return { dryRun, day: null };
  const day = argv[i + 1] as Day;
  if (!DAYS.includes(day)) return { error: `--day must be one of ${DAYS.join(", ")}` };
  if (!dryRun) return { error: "--day only works with --dry-run" };
  return { dryRun, day };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(args.error);
    process.exit(1);
  }
  const chat = channelId();
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!args.dryRun && (!chat || !token)) {
    console.error("Set TELEGRAM_CHANNEL_ID and TELEGRAM_BOT_TOKEN");
    process.exit(1);
  }
  const { DB } = await import("../db/db.js");
  // A dry run can't write, even by mistake: one read-only transaction, rolled back.
  // Never a session SET: through Supabase's transaction pooler it would stick to
  // the server connection and make it read-only for the bot and the scraper.
  const client = args.dryRun ? await DB.connect() : null;
  if (client) await client.query("BEGIN TRANSACTION READ ONLY");
  const db = (client ?? DB) as unknown as Pool;
  const today = chisinauDate();
  try {
    await runChannelPost(db, token && !args.dryRun ? new Api(token) : null, {
      today, day: args.day ?? dayOf(today), dryRun: args.dryRun, chat, verify: liveCheck,
    });
  } catch (err: any) {
    // Not the error object: it can carry the request URL with the token.
    console.error("Channel post failed:", err?.description ?? err?.message ?? String(err));
    process.exitCode = 1;
  } finally {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
      client.release();
    }
    await DB.end();
  }
}
