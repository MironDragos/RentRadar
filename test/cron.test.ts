// Vercel cron routes: GET /cron/channel and GET /cron/scrape (src/api/cron.ts).
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import type pg from "pg";
import { chisinauHour, cronRouter, runDetail, type CronDeps } from "../src/api/cron.js";
import { chisinauDate } from "../src/telegram/channel.js";
import { scrapedWithin } from "../src/scraper/runScrape.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";

vi.mock("../src/db/db.js", () => ({ DB: {} }));

const SECRET = "cron-test-secret";
const noDb = () => { throw new Error("no database in this test"); };

function fakeTelegram() {
  const calls: string[] = [];
  const api = new Proxy({}, { get: (_t, name) => async () => { calls.push(String(name)); return { message_id: 1 }; } });
  return { calls, telegram: () => api as any };
}

const appWith = (deps: CronDeps) => {
  const app = express();
  app.use("/cron", cronRouter(deps));
  return app;
};

// 12:00 Chișinău on a Monday (a rent day), winter time (UTC+2).
const MONDAY_NOON = new Date("2026-12-14T10:00:00Z");

describe("cron routes", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    process.env.TELEGRAM_CHANNEL_ID = "@test_channel";
    process.env.GITHUB_DISPATCH_TOKEN = "gh-test";
  });
  afterEach(() => {
    process.env = { ...env };
    vi.restoreAllMocks();
  });

  it("answers 401 without the secret or with a wrong one, on both routes", async () => {
    const fetch = vi.fn();
    const tg = fakeTelegram();
    const app = appWith({ db: noDb, fetch: fetch as any, telegram: tg.telegram, now: () => MONDAY_NOON });
    for (const path of ["/cron/channel", "/cron/scrape"]) {
      expect((await request(app).get(path)).status).toBe(401);
      expect((await request(app).get(path).set("Authorization", "Bearer wrong")).status).toBe(401);
      expect((await request(app).get(path).set("Authorization", SECRET)).status).toBe(401);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(tg.calls).toEqual([]);
  });

  it("answers 401 to everyone when CRON_SECRET isn't set", async () => {
    delete process.env.CRON_SECRET;
    const app = appWith({ db: noDb, fetch: vi.fn() as any });
    expect((await request(app).get("/cron/scrape").set("Authorization", "Bearer ")).status).toBe(401);
    expect((await request(app).get("/cron/scrape").set("Authorization", "Bearer undefined")).status).toBe(401);
  });

  it("doesn't post before 09:00 in Chișinău (the summer cron in winter)", async () => {
    const tg = fakeTelegram();
    const at0805 = new Date("2026-12-14T06:05:00Z");
    expect(chisinauHour(at0805)).toBe(8);
    const res = await request(appWith({ db: noDb, telegram: tg.telegram, now: () => at0805 }))
      .get("/cron/channel").set("Authorization", `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ posted: false, day: "2026-12-14", reason: "before 09:00 in Chișinău" });
    expect(tg.calls).toEqual([]);
  });

  it("dispatches scrape.yml on main with the right request", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const res = await request(appWith({ db: noDb, fetch: fetch as any }))
      .get("/cron/scrape").set("Authorization", `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ github: 204 });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/MironDragos/RentRadar/actions/workflows/scrape.yml/dispatches");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer gh-test");
    expect(JSON.parse(String(init.body))).toEqual({ ref: "main", inputs: { auto: "true" } });
  });

  it("passes GitHub's error status on", async () => {
    const fetch = vi.fn(async () => new Response("Bad credentials", { status: 401 }));
    const res = await request(appWith({ db: noDb, fetch: fetch as any }))
      .get("/cron/scrape").set("Authorization", `Bearer ${SECRET}`);
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ github: 401, detail: "Bad credentials" });
  });

  it("refuses to dispatch without GITHUB_DISPATCH_TOKEN", async () => {
    delete process.env.GITHUB_DISPATCH_TOKEN;
    const fetch = vi.fn();
    const res = await request(appWith({ db: noDb, fetch: fetch as any }))
      .get("/cron/scrape").set("Authorization", `Bearer ${SECRET}`);
    expect(res.status).toBe(500);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("cron routes on the database", () => {
  let pool: pg.Pool;
  const env = { ...process.env };
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  afterAll(() => pool.end());
  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    process.env.TELEGRAM_CHANNEL_ID = "@test_channel";
  });
  afterEach(() => { process.env = { ...env }; });

  it("does nothing on a day that already has its post", async () => {
    const day = chisinauDate(MONDAY_NOON);
    await pool.query("INSERT INTO tg_channel_post (posted_on, kind, message_id, listing_ids) VALUES ($1, 'rent', 7, '{}')", [day]);
    const tg = fakeTelegram();
    const app = appWith({ db: () => pool as any, telegram: tg.telegram, now: () => MONDAY_NOON });
    for (let i = 0; i < 2; i++) {
      const res = await request(app).get("/cron/channel").set("Authorization", `Bearer ${SECRET}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ posted: false, day, reason: `${day}: already posted today.` });
    }
    expect(tg.calls).toEqual([]);
    const n = await pool.query("SELECT count(*)::int AS n FROM tg_channel_post WHERE posted_on = $1", [day]);
    expect(n.rows[0].n).toBe(1);
  });

  it("scrapedWithin sees a run that started in the window", async () => {
    expect(await scrapedWithin(pool as any, 20)).toBe(false);
    await pool.query("INSERT INTO scrape_run (started_at, links_found) VALUES (now() - interval '3 hours', 1)");
    expect(await scrapedWithin(pool as any, 20)).toBe(true);
    expect(await scrapedWithin(pool as any, 2)).toBe(false);
  });
});

describe("runDetail", () => {
  it("keeps the flags and the reason, not the whole answer", () => {
    expect(runDetail({ sent: false, reason: "only on Mondays", lines: 12 })).toBe("sent=false reason=only on Mondays");
    expect(runDetail({ lines: 3 })).toBeNull();
    expect(runDetail(undefined)).toBeNull();
  });
});
