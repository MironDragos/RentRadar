// The weekly Facebook summary (src/promo/stats.ts, fbGraph.ts) and its crons (src/api/cron.ts).
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import type pg from "pg";
import { cronRouter, chisinauWeekday } from "../src/api/cron.js";
import {
  followers, graphFromEnv, lastValue, pageWeek, postTitle, postTotals, sumValues, weekPosts, type Graph, type PostWeek,
} from "../src/promo/fbGraph.js";
import {
  adminChat, dailyDeltas, insightsLine, MAX_LINES, pagePostLines, perDayLine, splitSrc, weeklySummary, withLive,
} from "../src/promo/stats.js";
import { textProblems } from "../src/promo/text.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

vi.mock("../src/db/db.js", () => ({ DB: {} }));

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

/**
 * A Graph API stand-in: answers by path, or by "path?metric=<metric>" for insights
 * (checked first); anything else is a 400 error, as Meta answers an invalid metric.
 */
function fakeFetch(routes: Record<string, unknown>) {
  const seen: { url: string; auth: string | null }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    seen.push({ url, auth: new Headers(init?.headers).get("authorization") });
    const u = new URL(url);
    const path = u.pathname.replace(/^\/v[\d.]+\//, "");
    const byMetric = `${path}?metric=${u.searchParams.get("metric")}`;
    if (byMetric in routes) return json(routes[byMetric]);
    return path in routes ? json(routes[path]) : json({ error: { message: "nope" } }, 400);
  }) as unknown as typeof fetch;
  return { f, seen };
}

const ENV = { FB_PAGE_ID: "123", FB_PAGE_TOKEN: "page-token" } as NodeJS.ProcessEnv;
const POSTS = {
  data: [
    {
      id: "123_1", created_time: "2026-12-10T08:00:00+0000", message: "Piața chiriilor în Chișinău, 01.12-07.12\nrest",
      shares: { count: 2 }, reactions: { summary: { total_count: 30 } }, comments: { summary: { total_count: 5 } },
    },
    { id: "123_2", created_time: "2026-12-12T08:00:00+0000", message: "Sfat", reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 1 } } },
  ],
};
/** Insights for post 123_1 in one call; 123_2 refuses the combined call and answers one metric. */
const POST_INSIGHTS = {
  "123_1/insights": {
    data: [
      { name: "post_total_media_view_unique", values: [{ value: 640 }] },
      { name: "post_media_view", values: [{ value: 800 }] },
      { name: "post_clicks", values: [{ value: 14 }] },
    ],
  },
  "123_2/insights?metric=post_total_media_view_unique": { data: [{ name: "post_total_media_view_unique", values: [{ value: 200 }] }] },
};
const day = (value: number, end: string) => ({ value, end_time: `${end}T08:00:00+0000` });
const PAGE_INSIGHTS = {
  "123/insights?metric=page_daily_follows_unique": { data: [{ values: [day(3, "2026-12-09"), day(4, "2026-12-10")] }] },
  "123/insights?metric=page_daily_unfollows_unique": { data: [{ values: [day(1, "2026-12-10")] }] },
  "123/insights?metric=page_total_media_view_unique": { data: [{ values: [day(900, "2026-12-13"), day(1200, "2026-12-14")] }] },
  "123/insights?metric=page_post_engagements": { data: [{ values: [day(30, "2026-12-10"), day(20, "2026-12-11")] }] },
  // page_media_view: not answered (an error), so it prints n/a.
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

  it("falls back to the page_follows metric when followers_count doesn't answer", async () => {
    const { f } = fakeFetch({ "123/insights?metric=page_follows": { data: [{ values: [day(40, "2026-12-13"), day(41, "2026-12-14"), { value: null }] }] } });
    expect(await followers(graphFromEnv(f, ENV))).toBe(41);
    expect(await followers(graphFromEnv(fakeFetch({}).f, ENV))).toBeNull();
    expect(await followers(null)).toBeNull();
  });

  it("reads each post's reach, views and clicks, metric by metric when the combined call fails", async () => {
    const { f, seen } = fakeFetch({ "123/published_posts": POSTS, ...POST_INSIGHTS });
    const g = graphFromEnv(f, ENV)!;
    const posts = (await weekPosts(g, new Date("2026-12-07T00:00:00Z")))!;
    expect(posts).toEqual([
      { id: "123_2", created: "2026-12-12T08:00:00+0000", title: "Sfat", reactions: 12, comments: 1, shares: 0, reach: 200, views: null, clicks: null },
      { id: "123_1", created: "2026-12-10T08:00:00+0000", title: "Piața chiriilor în Chișinău, 01.12-07.12", reactions: 30, comments: 5, shares: 2, reach: 640, views: 800, clicks: 14 },
    ]);
    expect(new URL(seen[0]!.url).searchParams.get("since")).toBe(String(Date.UTC(2026, 11, 7) / 1000));
    expect(postTotals(posts)).toEqual({ posts: 2, reactions: 42, comments: 6, shares: 2, reach: 840, views: 800, clicks: 14 });
    expect(postTotals([])).toEqual({ posts: 0, reactions: 0, comments: 0, shares: 0, reach: null, views: null, clicks: null });
  });

  it("uses the older /posts edge when published_posts is refused; errors become null", async () => {
    const { f } = fakeFetch({ "123/posts": POSTS });
    const posts = (await weekPosts(graphFromEnv(f, ENV), new Date()))!;
    expect(posts.map((p) => [p.id, p.reach])).toEqual([["123_2", null], ["123_1", null]]);
    const broken = graphFromEnv((async () => { throw new Error("offline"); }) as unknown as typeof fetch, ENV)!;
    expect(await followers(broken)).toBeNull();
    expect(await weekPosts(broken, new Date())).toBeNull();
    expect(await weekPosts(null, new Date())).toBeNull();
    expect(await pageWeek(null, new Date(), new Date())).toBeNull();
  });

  it("sums daily Page metrics, takes the newest weekly reach, and leaves a refused metric null", async () => {
    const { f, seen } = fakeFetch(PAGE_INSIGHTS);
    const w = await pageWeek(graphFromEnv(f, ENV), new Date("2026-12-07T06:30:00Z"), new Date("2026-12-14T06:30:00Z"));
    expect(w).toEqual({ follows: 7, unfollows: 1, reach: 1200, views: null, engagements: 50 });
    const reach = new URL(seen.find((s) => s.url.includes("page_total_media_view_unique"))!.url).searchParams;
    expect(reach.get("period")).toBe("week");
    expect(insightsLine(w)).toBe("Insights: urmăriri noi 7, dezabonări 1, acoperire 1 200, vizualizări n/a, interacțiuni 50");
    expect(insightsLine({ follows: null, unfollows: null, reach: null, views: null, engagements: null })).toBeNull();
    expect(insightsLine(null)).toBeNull();
  });

  it("reads insights values safely", () => {
    expect(lastValue({ data: [{ values: [{ value: 1 }, { value: 2 }] }] })).toBe(2);
    expect(lastValue({ data: [] })).toBeNull();
    expect(lastValue(null)).toBeNull();
    expect(sumValues({ data: [{ values: [{ value: 1 }, { value: "x" }, { value: 2 }] }] })).toBe(3);
    expect(sumValues({ data: [{ values: [] }] })).toBeNull();
    expect(postTitle("\n  Primul rând\nal doilea")).toBe("Primul rând");
    expect(postTitle("x".repeat(50))).toBe(`${"x".repeat(39)}…`);
    expect(postTitle(undefined)).toBe("");
  });
});

describe("follower math", () => {
  const rows = [{ date: "2026-12-07", n: 290 }, { date: "2026-12-08", n: 290 }, { date: "2026-12-10", n: 300 }, { date: "2026-12-14", n: 305 }];

  it("puts today's live count in place of today's stored row", () => {
    expect(withLive(rows, 312, "2026-12-14").at(-1)).toEqual({ date: "2026-12-14", n: 312 });
    expect(withLive(rows, 312, "2026-12-14")).toHaveLength(4);
    expect(withLive(rows.slice(0, 3), 312, "2026-12-14")).toHaveLength(4);
    expect(withLive(rows, null, "2026-12-14")).toBe(rows);
  });

  it("gives the change since the row before, per day", () => {
    expect(dailyDeltas(rows)).toEqual([
      { date: "2026-12-08", delta: 0 }, { date: "2026-12-10", delta: 10 }, { date: "2026-12-14", delta: 5 },
    ]);
    expect(perDayLine(rows)).toBe("Pe zile: 08.12 0, 10.12 +10, 14.12 +5");
    expect(perDayLine([{ date: "2026-12-14", n: 3 }])).toBeNull();
    expect(perDayLine([{ date: "2026-12-13", n: 4 }, { date: "2026-12-14", n: 3 }])).toBe("Pe zile: 14.12 -1");
  });

  it("lists the week's best posts by reach, with interactions and clicks", () => {
    const p = (o: Partial<PostWeek>): PostWeek => ({ id: "1", created: "2026-12-10T08:00:00+0000", title: "", reactions: 0, comments: 0, shares: 0, reach: null, views: null, clicks: null, ...o });
    expect(pagePostLines([
      p({ id: "a", title: "Sfat", reactions: 4, reach: 90 }),
      p({ id: "b", created: "2026-12-12T08:00:00+0000", title: "Piața", reactions: 10, comments: 3, shares: 1, reach: 300, clicks: 7 }),
    ])).toEqual([
      "Postări pe pagină: 2, acoperire 390, interacțiuni 18 (reacții 14, comentarii 3, distribuiri 1)",
      "1. 12.12 „Piața”: acoperire 300, interacțiuni 14, clickuri 7",
      "2. 10.12 „Sfat”: acoperire 90, interacțiuni 4",
    ]);
    expect(pagePostLines([])).toEqual(["Postări pe pagină: 0, acoperire n/a, interacțiuni 0 (reacții 0, comentarii 0, distribuiri 0)"]);
    expect(pagePostLines(null)).toEqual(["Postări pe pagină: n/a"]);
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

  it("leads with followers (now, week, per day) and the Page's week, then clicks, in ≤ 25 plain lines", async () => {
    const a = await seed(pool, { price: 600, m2: 75, zone: "Centru", offer: "De închiriat lunar" });
    const b = await seed(pool, { price: 450, m2: 66, zone: "Buiucani", offer: "De închiriat lunar" });
    await click(a, "fb-page-1012", 4, 9);
    await click(b, "fb-page-1012", 4, 3);
    await click(b, "fb-preturimici-1012", 4, 5);
    await click(a, "fb-reply-1112", 3, 2);
    await click(a, "fb-page-0112", 13, 50); // older than 7 days
    await click(a, "buton-fb-page-1012", 4, 3); // button presses, not visits
    await pool.query("INSERT INTO fb_daily (date, followers) VALUES ('2026-12-07', 290), ('2026-12-10', 300)");
    const { f } = fakeFetch({ "123": { followers_count: 312 }, "123/published_posts": POSTS, ...POST_INSIGHTS, ...PAGE_INSIGHTS });
    const text = await weeklySummary(pool, graphFromEnv(f, ENV), MONDAY_8);
    expect(text).toBe([
      "Facebook, ultimele 7 zile (08.12-14.12)",
      "Urmăritori pagină: 312 (+22 față de 07.12)",
      "Pe zile: 10.12 +10, 14.12 +12",
      "Insights: urmăriri noi 7, dezabonări 1, acoperire 1 200, vizualizări n/a, interacțiuni 50",
      "Postări pe pagină: 2, acoperire 840, interacțiuni 50 (reacții 42, comentarii 6, distribuiri 2)",
      "1. 10.12 „Piața chiriilor în Chișinău, 01.12-07.12”: acoperire 640, interacțiuni 37, clickuri 14",
      "2. 12.12 „Sfat”: acoperire 200, interacțiuni 13",
      "Canal Telegram: n/a",
      "Clickuri pe linkuri: 19 (pagină 12, preturimici 5, răspunsuri 2)",
      "Apăsări pe butonul de Facebook de pe site: 3",
      "Top postări după clickuri:",
      "1. pagină, 10.12: 12",
      "2. preturimici, 10.12: 5",
      "Cereri căutate cu fb:reply: 0",
      "Top anunțuri:",
      `1. #${a} Centru, 600 €: 11 clickuri`,
      `2. #${b} Buiucani, 450 €: 8 clickuri`,
    ].join("\n"));
    expect(text.split("\n").length).toBeLessThanOrEqual(MAX_LINES);
    expect(textProblems(text)).toEqual([]);
  });

  it("prints n/a instead of failing when Facebook isn't set up", async () => {
    const text = await weeklySummary(pool, null, MONDAY_8);
    expect(text.split("\n").slice(0, 3)).toEqual([
      "Facebook, ultimele 7 zile (08.12-14.12)", "Urmăritori pagină: n/a", "Postări pe pagină: n/a",
    ]);
    expect(text).toContain("Clickuri pe linkuri: 0");
    expect(text).not.toContain("Insights");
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
      saved: true, day: "2026-12-14", followers: 310, insights: null,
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
