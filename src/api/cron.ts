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

/** The channel posts from this hour on, Chișinău time (the summer/winter double cron fires an hour early half the year). */
export const POST_FROM_HOUR = 9;
/** One live check on 999.md may take this long before it counts as "unknown". */
const CHECK_TIMEOUT_MS = 10_000;
/** After this long, the remaining live checks answer "unknown" at once (the function stops at 300 s). */
const CHECKS_BUDGET_MS = 180_000;

export const SCRAPE_WORKFLOW = "scrape.yml";
const REPO = () => process.env.GITHUB_REPOSITORY?.trim() || "MironDragos/RentRadar";

export type CronDeps = {
  db: () => Pool;
  /** The Telegram API for a token (tests pass a fake). */
  telegram?: (token: string) => Api;
  verify?: Verify;
  fetch?: typeof fetch;
  now?: () => Date;
};

/** Hour of the day in Chișinău (0–23). */
export function chisinauHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Chisinau", hour: "2-digit", hourCycle: "h23" }).format(now));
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

export function cronRouter(deps: CronDeps): Router {
  const r = Router();
  r.use(requireSecret);
  r.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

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

  return r;
}
