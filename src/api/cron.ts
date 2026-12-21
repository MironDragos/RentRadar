// Vercel cron routes (vercel.json "crons"). GitHub's scheduler fired our jobs
// hours late (the channel post drifted past midnight in Chișinău), so the timing
// now comes from Vercel; GitHub Actions only does the long scrape itself.
//
// Vercel calls these with GET and "Authorization: Bearer $CRON_SECRET".
// Outside /v2 on purpose: the CDN cache rules there must never apply.
import { timingSafeEqual } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { Api } from "grammy";
import type { Pool } from "pg";
import { channelId, chisinauDate } from "../telegram/channel.js";
import { dayOf, runChannelPost } from "../telegram/channelPosts.js";
import { liveCheck, type Check, type Verify } from "../telegram/verify.js";
import { graphFromEnv, type Graph } from "../promo/fbGraph.js";
import { adminChat, snapshotFollowers, snapshotSubscribers, weeklySummary } from "../promo/stats.js";
import { verifyAd } from "./verify.js";
import type { VerifyFn } from "../promo/pick.js";
import {
  budgeted, PAGE_PLAN, runPageComments, runPagePost, snapshotInsights, type Notify, type PageKind,
} from "../promo/pageAuto.js";

/** The channel posts from this hour on, Chișinău time (the summer/winter double cron fires an hour early half the year). */
export const POST_FROM_HOUR = 9;
/** One live check on 999.md may take this long before it counts as "unknown". */
const CHECK_TIMEOUT_MS = 10_000;
/** After this long, the remaining live checks answer "unknown" at once (the function stops at 300 s). */
const CHECKS_BUDGET_MS = 180_000;

/** The weekly Facebook summary goes out at this hour on Mondays, Chișinău time. */
export const FB_WEEKLY_HOUR = 8;
/** The Page's daily post goes out at this hour, Chișinău time (two crons cover summer and winter). */
export const FB_POST_HOUR = 8;
const PAGE_KINDS: readonly PageKind[] = ["piata", "links", "sfat", "nolinks"];

export const SCRAPE_WORKFLOW = "scrape.yml";
const REPO = () => process.env.GITHUB_REPOSITORY?.trim() || "MironDragos/RentRadar";

export type CronDeps = {
  db: () => Pool;
  /** The Telegram API for a token (tests pass a fake). */
  telegram?: (token: string) => Api;
  verify?: Verify;
  fetch?: typeof fetch;
  now?: () => Date;
  /** The Facebook Graph client (tests pass a fake); default: from FB_PAGE_ID / FB_PAGE_TOKEN. */
  graph?: () => Graph | null;
  /** The live check of a listing for the Facebook posts (tests pass a fake); default: verifyAd. */
  verifyAd?: VerifyFn;
};

/** Hour of the day in Chișinău (0–23). */
export function chisinauHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Chisinau", hour: "2-digit", hourCycle: "h23" }).format(now));
}

/** Day of the week in Chișinău (0 = Sunday). */
export function chisinauWeekday(now: Date): number {
  const d = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Chisinau", weekday: "short" }).format(now);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(d);
}

/** 401 unless the request carries "Bearer $CRON_SECRET" (and the secret is set). */
function requireSecret(req: Request, res: Response, next: NextFunction): void {
  const secret = process.env.CRON_SECRET?.trim();
  const given = Buffer.from(req.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}

/** liveCheck with a per-check timeout and an overall budget, so the function never runs out of time. */
function boundedVerify(verify: Verify, now: () => number): Verify {
  const started = now();
  return async (l) => {
    if (now() - started > CHECKS_BUDGET_MS) return "unknown";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Check>((resolve) => { timer = setTimeout(() => resolve("unknown"), CHECK_TIMEOUT_MS); });
    try {
      return await Promise.race([verify(l), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** A short line from a cron's JSON answer for cron_run.detail (never the whole body). */
export function runDetail(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const keep = ["sent", "posted", "saved", "ok", "status", "reason", "error", "github", "detail"];
  const parts = keep.filter((k) => b[k] !== undefined && b[k] !== null).map((k) => `${k}=${String(b[k])}`);
  return parts.length ? parts.join(" ").slice(0, 500) : null;
}

/**
 * Writes every cron call to cron_run (030): a row when it starts, status and a short
 * detail when it answers. Best effort: a missing table or a database error never
 * blocks the cron itself.
 */
function logRuns(db: () => Pool) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const name = req.originalUrl.replace(/^\/cron/, "") || req.path;
    let id: Promise<number | null>;
    try {
      id = db().query<{ id: string }>("INSERT INTO cron_run (name) VALUES ($1) RETURNING id", [name])
        .then((r) => Number(r.rows[0]?.id ?? 0) || null)
        .catch(() => null);
    } catch {
      id = Promise.resolve(null);
    }
    // The row is closed before the answer goes out: on Vercel the function may be
    // frozen right after it answers, so work left for later can be lost.
    const json = res.json.bind(res);
    res.json = (b: unknown) => {
      void id
        .then((rowId) => rowId && db().query(
          "UPDATE cron_run SET finished_at = now(), status = $2, detail = $3 WHERE id = $1",
          [rowId, res.statusCode, runDetail(b)],
        ))
        .catch(() => undefined)
        .finally(() => json(b));
      return res;
    };
    next();
  };
}

export function cronRouter(deps: CronDeps): Router {
  const r = Router();
  r.use(requireSecret);
  r.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  r.use(logRuns(deps.db));

  // The channel's daily post. Idempotent: the database allows one post per Chișinău day.
  r.get("/channel", async (_req, res) => {
    const now = (deps.now ?? (() => new Date()))();
    const day = chisinauDate(now);
    if (chisinauHour(now) < POST_FROM_HOUR) {
      res.json({ posted: false, day, reason: `before ${String(POST_FROM_HOUR).padStart(2, "0")}:00 in Chișinău` });
      return;
    }
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chat = channelId();
    if (!token || !chat) {
      res.status(500).json({ posted: false, day, reason: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHANNEL_ID is not set" });
      return;
    }
    try {
      const api = (deps.telegram ?? ((t) => new Api(t)))(token);
      const out = await runChannelPost(deps.db(), api, {
        today: day, day: dayOf(day), dryRun: false, chat,
        verify: boundedVerify(deps.verify ?? liveCheck, Date.now), log: () => {},
      });
      res.json({ posted: out.status === "posted", day, messageId: out.messageId, reason: out.reason });
    } catch (err: any) {
      // Not the error object: it can carry the request URL with the token.
      const reason = String(err?.description ?? err?.message ?? err);
      console.error("Channel post failed:", reason);
      res.status(500).json({ posted: false, day, reason });
    }
  });

  // Starts the nightly scrape on GitHub Actions (a run takes hours: too long for a function).
  r.get("/scrape", async (_req, res) => {
    const token = process.env.GITHUB_DISPATCH_TOKEN?.trim();
    if (!token) {
      res.status(500).json({ error: "GITHUB_DISPATCH_TOKEN is not set" });
      return;
    }
    const url = `https://api.github.com/repos/${REPO()}/actions/workflows/${SCRAPE_WORKFLOW}/dispatches`;
    try {
      const gh = await (deps.fetch ?? fetch)(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
          "User-Agent": "rentradar-cron",
        },
        // auto: the run skips itself if a scrape already started in the last hours (src/index.ts).
        body: JSON.stringify({ ref: "main", inputs: { auto: "true" } }),
      });
      const detail = gh.ok ? undefined : (await gh.text()).slice(0, 300);
      res.status(gh.ok ? 200 : 502).json({ github: gh.status, detail });
    } catch (err: any) {
      res.status(502).json({ error: String(err?.message ?? err) });
    }
  });

  /** Today's channel subscribers into tg_channel_daily (028); never throws, the answer says why not. */
  const telegramSnapshot = async (day: string): Promise<{ saved: boolean; subscribers?: number; reason?: string }> => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token || !channelId()) return { saved: false, reason: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHANNEL_ID is not set" };
    try {
      const n = await snapshotSubscribers(deps.db(), (deps.telegram ?? ((t) => new Api(t)))(token), day);
      return n === null ? { saved: false, reason: "getChatMemberCount n/a" } : { saved: true, subscribers: n };
    } catch (err: any) {
      // Not the error object: it can carry the request URL with the token.
      return { saved: false, reason: String(err?.description ?? err?.message ?? err) };
    }
  };

  // Once a day: the Page's follower count (fb_daily) and the Telegram channel's
  // subscribers (tg_channel_daily), for the weekly change. One cron for both (Hobby plan).
  r.get("/fb-snapshot", async (_req, res) => {
    const day = chisinauDate((deps.now ?? (() => new Date()))());
    const telegram = await telegramSnapshot(day);
    const g = (deps.graph ?? (() => graphFromEnv(deps.fetch ?? fetch)))();
    if (!g) {
      res.json({ saved: false, day, reason: "FB_PAGE_ID or FB_PAGE_TOKEN is not set", telegram });
      return;
    }
    try {
      const n = await snapshotFollowers(deps.db(), g, day);
      // Insights need read_insights: without it they stay null, the followers still count.
      const insights = await snapshotInsights(deps.db(), g, (deps.now ?? (() => new Date()))()).catch((err: any) => ({ error: String(err?.message ?? err) }));
      res.json({ saved: n !== null, day, followers: n, reason: n === null ? "followers_count n/a" : undefined, insights, telegram });
    } catch (err: any) {
      res.status(500).json({ saved: false, day, reason: String(err?.message ?? err), telegram });
    }
  });

  // The weekly Facebook summary to the admin chat. Two crons (05:00 and 06:00 UTC on
  // Mondays) cover summer and winter time; only the one landing at 08:xx in Chișinău sends.
  r.get("/fb-weekly", async (req, res) => {
    const now = (deps.now ?? (() => new Date()))();
    const forced = req.query.force === "1";
    if (!forced && (chisinauWeekday(now) !== 1 || chisinauHour(now) !== FB_WEEKLY_HOUR)) {
      res.json({ sent: false, reason: `only on Mondays at ${String(FB_WEEKLY_HOUR).padStart(2, "0")}:xx in Chișinău` });
      return;
    }
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chat = adminChat();
    if (!token || !chat) {
      res.status(500).json({ sent: false, reason: "TELEGRAM_BOT_TOKEN or TELEGRAM_ADMIN_CHAT_ID is not set" });
      return;
    }
    try {
      const g = (deps.graph ?? (() => graphFromEnv(deps.fetch ?? fetch)))();
      await snapshotFollowers(deps.db(), g, chisinauDate(now));
      await telegramSnapshot(chisinauDate(now));
      const text = await weeklySummary(deps.db(), g, now);
      const api = (deps.telegram ?? ((t) => new Api(t)))(token);
      await api.sendMessage(chat, text, { link_preview_options: { is_disabled: true } });
      res.json({ sent: true, lines: text.split("\n").length });
    } catch (err: any) {
      // Not the error object: it can carry the request URL with the token.
      const reason = String(err?.description ?? err?.message ?? err);
      console.error("FB weekly summary failed:", reason);
      res.status(500).json({ sent: false, reason });
    }
  });

  const graphOf = () => (deps.graph ?? (() => graphFromEnv(deps.fetch ?? fetch)))();
  /** A text to the Telegram admin chat; false when it isn't set up or Telegram refuses. */
  const notify: Notify = async (text) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const chat = adminChat();
    if (!token || !chat) return false;
    try {
      await (deps.telegram ?? ((t) => new Api(t)))(token).sendMessage(chat, text.slice(0, 4000), { link_preview_options: { is_disabled: true } });
      return true;
    } catch (err: any) {
      console.error("Admin notify failed:", String(err?.description ?? err?.message ?? err));
      return false;
    }
  };
  const factVerify = () => budgeted(deps.verifyAd ?? ((l) => verifyAd(l, deps.fetch ?? fetch)));

  // The Page's post of the day (src/promo/pageAuto.ts). Two crons (05:47 and 06:47 UTC)
  // cover summer and winter time; only the one landing at 08:xx in Chișinău posts, and
  // only Monday to Friday. ?force=1 posts now (once a day still); &kind= picks the post.
  r.get("/fb-post", async (req, res) => {
    const now = (deps.now ?? (() => new Date()))();
    const day = chisinauDate(now);
    const forced = req.query.force === "1";
    const asked = typeof req.query.kind === "string" ? req.query.kind : null;
    if (asked && !PAGE_KINDS.includes(asked as PageKind)) {
      res.status(400).json({ posted: false, reason: `kind must be one of ${PAGE_KINDS.join(", ")}` });
      return;
    }
    const kind = (forced && asked ? asked : PAGE_PLAN[chisinauWeekday(now)]) as PageKind | null;
    if (!forced && chisinauHour(now) !== FB_POST_HOUR) {
      res.json({ posted: false, day, reason: `only at ${String(FB_POST_HOUR).padStart(2, "0")}:xx in Chișinău` });
      return;
    }
    if (!kind) {
      res.json({ posted: false, day, reason: "no Page post on this weekday" });
      return;
    }
    const g = graphOf();
    if (!g) {
      res.status(500).json({ posted: false, day, reason: "FB_PAGE_ID or FB_PAGE_TOKEN is not set" });
      return;
    }
    try {
      const out = await runPagePost(deps.db(), g, { day, kind, verify: factVerify(), notify, fetch: deps.fetch });
      res.status(out.status === "failed" ? 502 : 200).json({ posted: out.status === "posted", day, ...out });
    } catch (err: any) {
      const reason = String(err?.message ?? err);
      console.error("FB post failed:", reason);
      res.status(500).json({ posted: false, day, reason });
    }
  });

  // New comments on the Page's posts, a few times a day: clear requests get a reply with
  // verified listings as the Page; the rest go to the admin chat with a proposed answer.
  // FB_AUTO_REPLY=0: everything goes to the admin chat.
  r.get("/fb-comments", async (_req, res) => {
    const now = (deps.now ?? (() => new Date()))();
    const g = graphOf();
    if (!g) {
      res.status(500).json({ ok: false, reason: "FB_PAGE_ID or FB_PAGE_TOKEN is not set" });
      return;
    }
    try {
      const out = await runPageComments(deps.db(), g, {
        day: chisinauDate(now), now, verify: factVerify(), notify, autoReply: process.env.FB_AUTO_REPLY?.trim() !== "0",
      });
      res.json(out);
    } catch (err: any) {
      const reason = String(err?.message ?? err);
      console.error("FB comments failed:", reason);
      res.status(500).json({ ok: false, reason });
    }
  });

  return r;
}
