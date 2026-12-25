// Facebook campaign measurement (028): variant-tagged links, Telegram subscriber
// snapshots, the fb:reply query log, fb:log group posts and their weekly summary.
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import type pg from "pg";
import type { Pool } from "pg";
import { cronRouter } from "../src/api/cron.js";
import { checkVariant, takeVariant, trackedSrc, trackedUrl } from "../src/promo/links.js";
import { LOG_USAGE, parseLogArgs, saveGroupPost } from "../src/promo/log.js";
import { logReplyQuery, queryLogRow, replyText, type ReplyResult } from "../src/promo/reply.js";
import { clickBreakdown, deltaText, postLine, postStats, splitSrc, weeklySummary } from "../src/promo/stats.js";
import { commentText, textProblems } from "../src/promo/text.js";
import { readSearch } from "../src/telegram/intent.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

vi.mock("../src/db/db.js", () => ({ DB: {} }));

describe("variant-tagged links", () => {
  it("appends the variant to src, and leaves the old format alone without one", () => {
    expect(trackedSrc("preturimici", "2026-12-17", "lista")).toBe("fb-preturimici-1712-lista");
    expect(trackedSrc("preturimici", "2026-12-17")).toBe("fb-preturimici-1712");
    expect(trackedSrc("reply", "2026-12-17", null)).toBe("fb-reply-1712");
    expect(trackedUrl(5, "page", "2026-12-17", "unul")).toBe("https://rent-radar-front.vercel.app/anunt/5?src=fb-page-1712-unul");
    // Still fits POST /v2/promo/click's src rule (and the frontend's).
    expect(trackedSrc("chiriechisinaugroupmd", "2026-12-17", "abcdefghij0123456789")).toMatch(/^[a-z0-9-]{1,64}$/);
  });

  it("puts the variant in the first comment's links", () => {
    const p = { id: 7, zone: "Botanica", rooms: 2, studio: false, price: 350 } as any;
    expect(commentText([p], "preturimici", "2026-12-17", "lista")).toContain("/anunt/7?src=fb-preturimici-1712-lista");
  });

  it("tags fb:reply links with the variant", () => {
    const p = { id: 9, zone: "Botanica", rooms: 2, studio: false, m2: 50, price: 380, sim_diff_pct: -20, property_kind: "apartment" } as any;
    const s = readSearch("Botanica 2 camere 400")!.state;
    expect(replyText([p], s, "2026-12-17", "scurt")).toContain("/anunt/9?src=fb-reply-1712-scurt");
    expect(replyText([p], s, "2026-12-17")).toContain("/anunt/9?src=fb-reply-1712\n");
  });

  it("reads --variant from CLI arguments and refuses bad slugs", () => {
    expect(takeVariant(["Botanica", "2", "camere"])).toEqual({ rest: ["Botanica", "2", "camere"], variant: null });
    expect(takeVariant(["--variant", "Lista", "Botanica 400"])).toEqual({ rest: ["Botanica 400"], variant: "lista" });
    expect(takeVariant(["Botanica 400", "--variant=reply"])).toEqual({ rest: ["Botanica 400"], variant: "reply" });
    expect(() => takeVariant(["--variant"])).toThrow(/needs a value/);
    expect(() => takeVariant(["--variant", "--x"])).toThrow(/needs a value/);
    expect(() => checkVariant("a-b")).toThrow(/variant/);
    expect(() => checkVariant("1lista")).toThrow(/variant/);
    expect(() => checkVariant("x".repeat(21))).toThrow(/variant/);
    expect(checkVariant("v2")).toBe("v2");
  });

  it("splits old and new src formats into channel, group and variant", () => {
    expect(splitSrc("fb-preturimici-1712-lista")).toEqual({ where: "preturimici", ddmm: "1712", variant: "lista", channel: "group" });
    expect(splitSrc("fb-reply-1412")).toEqual({ where: "reply", ddmm: "1412", channel: "reply" });
    expect(splitSrc("fb-reply-1412-reply")).toEqual({ where: "reply", ddmm: "1412", variant: "reply", channel: "reply" });
    expect(splitSrc("fb-page-0812-unul")).toMatchObject({ where: "page", variant: "unul", channel: "page" });
    // A dashed "where" from before still parses the same way.
    expect(splitSrc("fb-some-group-1412")).toEqual({ where: "some-group", ddmm: "1412", channel: "group" });
    expect(splitSrc("fb-preturimici-14125")).toEqual({ where: "fb-preturimici-14125" });
    expect(splitSrc("newsletter")).toEqual({ where: "newsletter" });
  });
});

describe("summary math", () => {
  const bySrc = [
    { src: "fb-preturimici-1512-lista", n: 4 },
    { src: "fb-preturimici-1612-lista", n: 2 },
    { src: "fb-preturimici-1612-unul", n: 3 },
    { src: "fb-preturimici-1412", n: 1 },
    { src: "fb-page-1612", n: 5 },
    { src: "fb-reply-1612", n: 2 },
    { src: "other", n: 1 },
  ];

  it("adds clicks up per channel, group and variant (all days together)", () => {
    expect(clickBreakdown(bySrc)).toEqual([
      { channel: "group", where: "preturimici", variant: "lista", n: 6 },
      { channel: "page", where: "page", variant: null, n: 5 },
      { channel: "group", where: "preturimici", variant: "unul", n: 3 },
      { channel: "reply", where: "reply", variant: null, n: 2 },
      { channel: null, where: "other", variant: null, n: 1 },
      { channel: "group", where: "preturimici", variant: null, n: 1 },
    ]);
    expect(clickBreakdown([])).toEqual([]);
  });

  it("joins logged posts with their clicks: posts, views, clicks per 100 views", () => {
    const stats = postStats([
      { group_slug: "preturimici", variant: "lista", views: 1000 },
      { group_slug: "preturimici", variant: "lista", views: 500 },
      { group_slug: "preturimici", variant: "unul", views: null },
      { group_slug: "preturimici", variant: null, views: 300 },
      { group_slug: "chiriedirect", variant: null, views: 0 },
    ], bySrc);
    expect(stats).toEqual([
      { group: "preturimici", variant: "lista", posts: 2, views: 1500, clicks: 6, per100: 0.4 },
      { group: "preturimici", variant: "unul", posts: 1, views: null, clicks: 3, per100: null },
      { group: "preturimici", variant: null, posts: 1, views: 300, clicks: 1, per100: 0.3 },
      { group: "chiriedirect", variant: null, posts: 1, views: 0, clicks: 0, per100: null },
    ]);
    expect(stats.map(postLine)).toEqual([
      "- preturimici/lista: 2 postări, 1 500 vizualizări, 6 clickuri, 0,4 la 100 vizualizări",
      "- preturimici/unul: 1 postare, vizualizări n/a, 3 clickuri",
      "- preturimici: 1 postare, 300 vizualizări, 1 clickuri, 0,3 la 100 vizualizări",
      "- chiriedirect: 1 postare, 0 vizualizări, 0 clickuri",
    ]);
    for (const l of stats.map(postLine)) expect(textProblems(l)).toEqual([]);
  });

  it("rounds clicks per 100 views to one decimal", () => {
    const [s] = postStats([{ group_slug: "g1", variant: null, views: 3 }], [{ src: "fb-g1-0101", n: 1 }]);
    expect(s!.per100).toBe(33.3);
  });

  it("shows the change against the first day of the window", () => {
    expect(deltaText(140, [{ date: "2026-12-07", n: 128 }, { date: "2026-12-10", n: 135 }], "2026-12-14")).toBe("140 (+12 față de 07.12)");
    expect(deltaText(120, [{ date: "2026-12-08", n: 128 }], "2026-12-14")).toBe("120 (-8 față de 08.12)");
    expect(deltaText(5, [{ date: "2026-12-14", n: 5 }], "2026-12-14")).toBe("5 (schimbarea apare după prima săptămână de date)");
    expect(deltaText(131, [{ date: "2026-12-07", n: 120 }], "2026-12-14", "abonați")).toBe("131 abonați (+11 față de 07.12)");
    expect(deltaText(5, [], "2026-12-14")).toBe("5 (schimbarea apare după prima săptămână de date)");
  });
});

describe("fb:log arguments", () => {
  const groups = [{ slug: "preturimici" }, { slug: "chiriedirect" }];
  const today = "2026-12-16";

  it("reads a full post, and defaults the date to today", () => {
    expect(parseLogArgs(
      ["--group", "preturimici", "--variant", "lista", "--views", "1.2K", "--comments", "4", "--reactions=15", "--note", " fără poză "],
      today, groups,
    )).toEqual({ posted_on: today, group_slug: "preturimici", variant: "lista", views: 1200, comments: 4, reactions: 15, note: "fără poză" });
    expect(parseLogArgs(["--group", "chiriedirect", "--date", "2026-12-15", "--views", "1 350"], today, groups)).toEqual({
      posted_on: "2026-12-15", group_slug: "chiriedirect", variant: null, views: 1350, comments: null, reactions: null, note: null,
    });
    expect(parseLogArgs(["--group=preturimici", "--views", "2,5k"], today, groups).views).toBe(2500);
  });

  it("refuses typos with the reason", () => {
    expect(() => parseLogArgs([], today, groups)).toThrow(/--group is required/);
    expect(() => parseLogArgs(["--group", "nope"], today, groups)).toThrow(/unknown group "nope"; known: preturimici, chiriedirect/);
    expect(() => parseLogArgs(["--group", "preturimici", "--views", "-3"], today, groups)).toThrow(/--views/);
    expect(() => parseLogArgs(["--group", "preturimici", "--views", "abc"], today, groups)).toThrow(/--views/);
    expect(() => parseLogArgs(["--group", "preturimici", "--date", "2026-12-17"], today, groups)).toThrow(/--date/);
    expect(() => parseLogArgs(["--group", "preturimici", "--date", "16.12.2026"], today, groups)).toThrow(/--date/);
    expect(() => parseLogArgs(["--group", "preturimici", "--variant", "a b"], today, groups)).toThrow(/variant/);
    expect(() => parseLogArgs(["--group", "preturimici", "--likes", "3"], today, groups)).toThrow(/unknown argument/);
    expect(() => parseLogArgs(["--group", "preturimici", "--views"], today, groups)).toThrow(/needs a value/);
    expect(LOG_USAGE).toMatch(/npm run fb:log -- --group/);
  });
});

describe("fb:reply query log", () => {
  it("keeps what was read from the request and the result count", () => {
    const s = readSearch("Botanica 2 camere 400")!.state;
    const r: ReplyResult = { text: "…", search: s, results: 3 };
    expect(queryLogRow("Botanica 2 camere 400", r, "scurt")).toEqual({
      query: "Botanica 2 camere 400", svc: "r", zones: ["Botanica"], rooms: 2, max_price: 400, results: 3, variant: "scurt",
    });
    expect(queryLogRow("salut", { text: "nimic potrivit", search: null, results: 0 })).toEqual({
      query: "salut", svc: null, zones: null, rooms: null, max_price: null, results: 0, variant: null,
    });
    expect(queryLogRow("x".repeat(900), { text: "", search: null, results: 0 }).query).toHaveLength(500);
  });

  it("never throws when the database is unreachable", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const down = { query: async () => { throw new Error("connect ECONNREFUSED"); } } as unknown as Pool;
    expect(await logReplyQuery(down, queryLogRow("Botanica", { text: "", search: null, results: 0 }))).toBe(false);
    expect(String(err.mock.calls[0]?.[0])).toMatch(/not logged \(connect ECONNREFUSED\)/);
    err.mockRestore();
  });
});

describe("/cron/fb-snapshot: Telegram channel subscribers", () => {
  const SECRET = "cron-test-secret";
  const env = { ...process.env };
  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    process.env.TELEGRAM_CHANNEL_ID = "@test_channel";
  });
  afterEach(() => { process.env = { ...env }; });

  const run = (o: { count: () => Promise<number>; query?: (sql: string, p: unknown[]) => Promise<unknown> }) => {
    const queries: unknown[][] = [];
    const db = { query: async (sql: string, p: unknown[]) => { queries.push([sql, p]); return (o.query ?? (async () => ({ rows: [] })))(sql, p); } };
    const app = express();
    app.use("/cron", cronRouter({
      db: () => db as unknown as Pool, graph: () => null, now: () => new Date("2026-12-16T20:50:00Z"),
      telegram: () => ({ getChatMemberCount: o.count }) as any,
    }));
    return { queries, res: request(app).get("/cron/fb-snapshot").set("Authorization", `Bearer ${SECRET}`) };
  };

  it("stores the count for the Chișinău day even without the Facebook token", async () => {
    const { queries, res } = run({ count: async () => 140 });
    expect((await res).body).toEqual({
      saved: false, day: "2026-12-16", reason: "FB_PAGE_ID or FB_PAGE_TOKEN is not set",
      telegram: { saved: true, subscribers: 140 },
    });
    // The run itself is logged to cron_run too (030).
    const saved = queries.filter(([sql]) => /INSERT INTO tg_channel_daily/.test(String(sql)));
    expect(saved).toHaveLength(1);
    expect(saved[0]![1]).toEqual(["2026-12-16", 140]);
  });

  it("answers why not when Telegram or the table fails, and still answers 200", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const tgDown = await run({ count: async () => { throw new Error("Bad Request: chat not found"); } }).res;
    expect(tgDown.status).toBe(200);
    expect(tgDown.body.telegram).toEqual({ saved: false, reason: "getChatMemberCount n/a" });
    const noTable = await run({ count: async () => 5, query: async () => { throw new Error('relation "tg_channel_daily" does not exist'); } }).res;
    expect(noTable.status).toBe(200);
    expect(noTable.body.telegram).toEqual({ saved: false, reason: 'relation "tg_channel_daily" does not exist' });
    delete process.env.TELEGRAM_CHANNEL_ID;
    expect((await run({ count: async () => 5 }).res).body.telegram).toEqual({ saved: false, reason: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHANNEL_ID is not set" });
    err.mockRestore();
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("weekly summary with 028 data", () => {
  let pool: pg.Pool;
  // Monday 14 Dec 2026, 08:30 in Chișinău (UTC+2).
  const MONDAY_8 = new Date("2026-12-14T06:30:00Z");
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(() => pool.query("TRUNCATE listing, price_history, fb_daily, tg_channel_daily, fb_reply_query, fb_group_post RESTART IDENTITY CASCADE"));
  afterAll(() => pool.end());

  const click = (id: number, src: string, daysAgo: number, n: number) =>
    pool.query(
      `INSERT INTO promo_click (listing_id, src, ua_hash, created_at)
       SELECT $1, $2, 'h' || g, $4::timestamptz - make_interval(days => $3) FROM generate_series(1, $5) g`,
      [id, src, daysAgo, MONDAY_8.toISOString(), n],
    );

  it("shows subscribers, clicks per variant, logged group posts and fb:reply requests", async () => {
    const a = await seed(pool, { price: 400, m2: 50, zone: "Botanica", offer: "De închiriat lunar" });
    await click(a, "fb-preturimici-1012-lista", 4, 6);
    await click(a, "fb-preturimici-1112-unul", 3, 2);
    await click(a, "fb-reply-1112", 3, 1);
    await pool.query("INSERT INTO tg_channel_daily (date, subscribers) VALUES ('2026-12-07', 120), ('2026-12-13', 131)");
    await saveGroupPost(pool, { posted_on: "2026-12-10", group_slug: "preturimici", variant: "lista", views: 1500, comments: 3, reactions: 9, note: null });
    await saveGroupPost(pool, { posted_on: "2026-12-11", group_slug: "preturimici", variant: "unul", views: 800, comments: null, reactions: null, note: "test" });
    await saveGroupPost(pool, { posted_on: "2026-12-01", group_slug: "preturimici", variant: "lista", views: 9000, comments: 0, reactions: 0, note: null }); // older
    const row = (results: number) => ({ query: "Botanica 400", svc: "r", zones: ["Botanica"], rooms: 0, max_price: 400, results, variant: null });
    expect(await logReplyQuery(pool, row(3))).toBe(true);
    expect(await logReplyQuery(pool, row(0))).toBe(true);
    expect((await pool.query("SELECT query, zones, max_price, results FROM fb_reply_query ORDER BY id")).rows[0])
      .toEqual({ query: "Botanica 400", zones: ["Botanica"], max_price: 400, results: 3 });

    const text = await weeklySummary(pool, null, MONDAY_8);
    expect(text).toBe([
      "Facebook, ultimele 7 zile (08.12-14.12)",
      "Urmăritori pagină: n/a",
      "Postări pe pagină: n/a",
      "Canal Telegram: 131 abonați (+11 față de 07.12)",
      "Clickuri pe linkuri: 9 (preturimici 8, răspunsuri 1)",
      "Pe variante: preturimici/lista 6, preturimici/unul 2, răspunsuri 1",
      "Top postări după clickuri:",
      "1. preturimici, 10.12, lista: 6",
      "2. preturimici, 11.12, unul: 2",
      "Postări în grupuri (fb:log):",
      "- preturimici/lista: 1 postare, 1 500 vizualizări, 6 clickuri, 0,4 la 100 vizualizări",
      "- preturimici/unul: 1 postare, 800 vizualizări, 2 clickuri, 0,3 la 100 vizualizări",
      "Cereri căutate cu fb:reply: 2, fără rezultat 1",
      "Top anunțuri:",
      `1. #${a} Botanica, 400 €: 9 clickuri`,
    ].join("\n"));
    expect(textProblems(text)).toEqual([]);
  });

  it("refuses bad rows in the database too", async () => {
    await expect(pool.query("INSERT INTO fb_group_post (posted_on, group_slug, variant) VALUES ('2026-12-10', 'pret-urimici', null)")).rejects.toThrow();
    await expect(pool.query("INSERT INTO fb_group_post (posted_on, group_slug, variant) VALUES ('2026-12-10', 'preturimici', 'a-b')")).rejects.toThrow();
    await expect(pool.query("INSERT INTO tg_channel_daily (date, subscribers) VALUES ('2026-12-10', -1)")).rejects.toThrow();
  });

  it("works in a read-only transaction before 028 is applied (n/a, no error)", async () => {
    await pool.query("DROP TABLE tg_channel_daily, fb_reply_query, fb_group_post");
    const client = await pool.connect();
    try {
      await client.query("BEGIN TRANSACTION READ ONLY");
      const text = await weeklySummary(client as unknown as Pool, null, MONDAY_8);
      expect(text).toContain("Canal Telegram: n/a");
      expect(text).not.toContain("fb:reply");
      expect(text).not.toContain("fb:log");
      expect(text).toContain("Clickuri pe linkuri: 0");
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await resetTestDb(pool);
    }
  });
});
