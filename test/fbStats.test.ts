// The weekly Facebook summary (src/promo/stats.ts, fbGraph.ts) and its crons (src/api/cron.ts).
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import type pg from "pg";
import { cronRouter, chisinauWeekday } from "../src/api/cron.js";
import { followers, graphFromEnv, postTotals, type Graph } from "../src/promo/fbGraph.js";
import { adminChat, splitSrc, weeklySummary } from "../src/promo/stats.js";
import { textProblems } from "../src/promo/text.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

vi.mock("../src/db/db.js", () => ({ DB: {} }));

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

/** A Graph API stand-in: answers by path; anything else is a 400 error. */
function fakeFetch(routes: Record<string, unknown>) {
  const seen: { url: string; auth: string | null }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    seen.push({ url, auth: new Headers(init?.headers).get("authorization") });
    const path = new URL(url).pathname.replace(/^\/v[\d.]+\//, "");
    return path in routes ? json(routes[path]) : json({ error: { message: "nope" } }, 400);
  }) as unknown as typeof fetch;
  return { f, seen };
}

const ENV = { FB_PAGE_ID: "123", FB_PAGE_TOKEN: "page-token" } as NodeJS.ProcessEnv;
const POSTS = {
  data: [
    { id: "123_1", shares: { count: 2 }, reactions: { summary: { total_count: 30 } }, comments: { summary: { total_count: 5 } } },
    { id: "123_2", reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 1 } } },
  ],
};

describe("Graph API reads", () => {
  it("is off without FB_PAGE_ID / FB_PAGE_TOKEN, and keeps the token out of the URL", async () => {
    expect(graphFromEnv(fetch, {} as NodeJS.ProcessEnv)).toBeNull();
    const { f, seen } = fakeFetch({ "123": { followers_count: 312, id: "123" } });
    const g = graphFromEnv(f, { ...ENV, FB_GRAPH_VERSION: "v99.0" })!;
    expect(await followers(g)).toBe(312);
    expect(seen[0]!.url).toBe("https://graph.facebook.com/v99.0/123?fields=followers_count");
    expect(seen[0]!.auth).toBe("Bearer page-token");
  });

  it("adds up the posts and post_media_view where available; errors become null", async () => {
    const { f } = fakeFetch({ "123/posts": POSTS, "123_1/insights": { data: [{ values: [{ value: 800 }] }] } });
    const g = graphFromEnv(f, ENV)!;
    expect(await postTotals(g, new Date())).toEqual({ posts: 2, reactions: 42, comments: 6, shares: 2, views: 800 });
    const broken = graphFromEnv((async () => { throw new Error("offline"); }) as unknown as typeof fetch, ENV)!;
    expect(await followers(broken)).toBeNull();
    expect(await postTotals(broken, new Date())).toBeNull();
    expect(await postTotals(null, new Date())).toBeNull();
  });
});

describe("helpers", () => {
  it("reads tracked sources and the admin chat", () => {
    expect(splitSrc("fb-preturimici-1412")).toEqual({ where: "preturimici", ddmm: "1412", channel: "group" });
    expect(splitSrc("fb-page-0812")).toEqual({ where: "page", ddmm: "0812", channel: "page" });
    expect(splitSrc("newsletter")).toEqual({ where: "newsletter" });
    expect(adminChat({ TELEGRAM_ADMIN_CHAT_ID: " 5 ", ADMIN_CHAT_ID: "7" } as any)).toBe("5");
    expect(adminChat({ ADMIN_CHAT_ID: "7" } as any)).toBe("7");
    expect(chisinauWeekday(new Date("2026-12-14T06:30:00Z"))).toBe(1);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("weekly summary and crons", () => {
  let pool: pg.Pool;
  const SECRET = "cron-test-secret";
  // Monday 14 Dec 2026, 08:30 in Chișinău (UTC+2).
  const MONDAY_8 = new Date("2026-12-14T06:30:00Z");
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, fb_daily RESTART IDENTITY CASCADE");
    process.env.CRON_SECRET = SECRET;
  });
  afterEach(() => { vi.unstubAllEnvs(); delete process.env.CRON_SECRET; });
  afterAll(() => pool.end());

  const click = (id: number, src: string, daysAgo = 1, n = 1) =>
    pool.query(
      `INSERT INTO promo_click (listing_id, src, ua_hash, created_at)
       SELECT $1, $2, 'h' || g, $4::timestamptz - make_interval(days => $3) FROM generate_series(1, $5) g`,
      [id, src, daysAgo, MONDAY_8.toISOString(), n],
    );

  it("has followers, clicks per source, top posts and listings, Page totals, in ≤ 15 plain lines", async () => {
    const a = await seed(pool, { price: 600, m2: 75, zone: "Centru", offer: "De închiriat lunar" });
    const b = await seed(pool, { price: 450, m2: 66, zone: "Buiucani", offer: "De închiriat lunar" });
    await click(a, "fb-page-1012", 4, 9);
    await click(b, "fb-page-1012", 4, 3);
    await click(b, "fb-preturimici-1012", 4, 5);
    await click(a, "fb-reply-1112", 3, 2);
    await click(a, "fb-page-0112", 13, 50); // older than 7 days
    await pool.query("INSERT INTO fb_daily (date, followers) VALUES ('2026-12-07', 290), ('2026-12-10', 300)");
    const { f } = fakeFetch({ "123": { followers_count: 312 }, "123/posts": POSTS });
    const text = await weeklySummary(pool, graphFromEnv(f, ENV), MONDAY_8);
    expect(text).toBe([
      "Facebook, ultimele 7 zile (08.12-14.12)",
      "Urmăritori: 312 (+22 față de 07.12)",
      "Canal Telegram: n/a",
      "Clickuri pe linkuri: 19 (pagină 12, preturimici 5, răspunsuri 2)",
      "Top postări după clickuri:",
      "1. pagină, 10.12: 12",
      "2. preturimici, 10.12: 5",
      "Cereri căutate cu fb:reply: 0",
      "Top anunțuri:",
      `1. #${a} Centru, 600 €: 11 clickuri`,
      `2. #${b} Buiucani, 450 €: 8 clickuri`,
      "Postări pe pagină: 2, reacții 42, comentarii 6, distribuiri 2",
      "Vizualizări postări: n/a",
    ].join("\n"));
    expect(text.split("\n").length).toBeLessThanOrEqual(25);
    expect(textProblems(text)).toEqual([]);
  });

  it("prints n/a instead of failing when Facebook isn't set up", async () => {
    const text = await weeklySummary(pool, null, MONDAY_8);
    expect(text).toContain("Urmăritori: n/a");
    expect(text).toContain("Clickuri pe linkuri: 0");
    expect(text).toContain("Postări pe pagină: n/a");
    expect(text).toContain("Vizualizări postări: n/a");
  });

  const appWith = (o: { graph?: Graph | null; now?: Date; sent?: unknown[] }) => {
    const app = express();
    const api = { sendMessage: async (...args: unknown[]) => { o.sent?.push(args); return { message_id: 1 }; } };
    app.use("/cron", cronRouter({ db: () => pool, graph: () => o.graph ?? null, now: () => o.now ?? MONDAY_8, telegram: () => api as any }));
    return app;
  };
  const get = (app: express.Express, path: string) => request(app).get(path).set("Authorization", `Bearer ${SECRET}`);

  it("/cron/fb-snapshot stores today's followers once (the last call wins)", async () => {
    expect((await get(appWith({}), "/cron/fb-snapshot")).body).toMatchObject({ saved: false, reason: "FB_PAGE_ID or FB_PAGE_TOKEN is not set" });
    const g = (n: number) => graphFromEnv(fakeFetch({ "123": { followers_count: n } }).f, ENV);
    expect((await get(appWith({ graph: g(310) }), "/cron/fb-snapshot")).body).toEqual({
      saved: true, day: "2026-12-14", followers: 310,
      telegram: { saved: false, reason: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHANNEL_ID is not set" },
    });
    await get(appWith({ graph: g(312) }), "/cron/fb-snapshot");
    expect((await pool.query("SELECT to_char(date,'YYYY-MM-DD') d, followers FROM fb_daily")).rows).toEqual([{ d: "2026-12-14", followers: 312 }]);
    const failing = graphFromEnv(fakeFetch({}).f, ENV); // Facebook answers with an error
    expect((await get(appWith({ graph: failing }), "/cron/fb-snapshot")).body).toMatchObject({ saved: false, reason: "followers_count n/a" });
    expect((await request(appWith({})).get("/cron/fb-snapshot")).status).toBe(401);
  });

  it("/cron/fb-weekly sends on Mondays at 08:xx Chișinău only, to the admin chat", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "bot");
    vi.stubEnv("TELEGRAM_ADMIN_CHAT_ID", "42");
    const sent: unknown[][] = [];
    const tuesday = new Date("2026-12-15T06:30:00Z");
    const mondaySeven = new Date("2026-12-14T05:30:00Z");
    expect((await get(appWith({ now: tuesday, sent }), "/cron/fb-weekly")).body.sent).toBe(false);
    expect((await get(appWith({ now: mondaySeven, sent }), "/cron/fb-weekly?summer=1")).body.sent).toBe(false);
    expect(sent).toHaveLength(0);
    const res = await get(appWith({ sent }), "/cron/fb-weekly");
    expect(res.body).toMatchObject({ sent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]![0]).toBe("42");
    expect(String(sent[0]![1])).toMatch(/^Facebook, ultimele 7 zile/);
    expect((await get(appWith({ now: tuesday, sent }), "/cron/fb-weekly?force=1")).body.sent).toBe(true);
  });
});
