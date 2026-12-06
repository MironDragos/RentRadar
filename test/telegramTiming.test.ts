// BOT_TIMING=1: durations of the cold start, API calls, queries and updates in the logs.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import type pg from "pg";
import { Bot } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { botHarness, fakeApi, type Call } from "./helpers/telegram.js";
import { resetColdStart, timeBot } from "../src/telegram/timing.js";

const lines = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[timing]"));

describe("timing of Telegram API calls", () => {
  afterEach(() => { delete process.env.BOT_TIMING; vi.restoreAllMocks(); });

  it("logs each call with its method, only when BOT_TIMING=1", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const bot = new Bot("123:test");
    fakeApi(bot, [] as Call[]);
    process.env.BOT_TIMING = "1";
    timeBot(bot);
    await bot.api.getMe();
    expect(lines(spy)).toEqual([expect.stringMatching(/^\[timing\] api getMe \d+ms$/)]);
    delete process.env.BOT_TIMING;
    const quiet = new Bot("123:test");
    fakeApi(quiet, [] as Call[]);
    timeBot(quiet);
    spy.mockClear();
    await quiet.api.getMe();
    expect(lines(spy)).toEqual([]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("timing in the bot", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  afterAll(() => pool.end());
  afterEach(() => { delete process.env.BOT_TIMING; vi.restoreAllMocks(); resetColdStart(); });

  it("logs the cold start once, every query without its parameters, and each update's total", async () => {
    process.env.BOT_TIMING = "1";
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const b = await botHarness(pool, { id: 4242 });
    await b.say("salut");
    await b.say("salut");
    const l = lines(spy);
    expect(l.filter((x) => x.includes("cold start"))).toHaveLength(1);
    expect(l.some((x) => /^\[timing\] db \d+ms INSERT INTO tg_user/.test(x))).toBe(true);
    expect(l.filter((x) => /^\[timing\] update \d+ total \d+ms$/.test(x))).toHaveLength(2);
    expect(l.join("\n")).not.toContain("4242"); // no chat ids or other parameters
  });

  it("logs nothing without BOT_TIMING", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const b = await botHarness(pool, { id: 4242 });
    await b.say("salut");
    expect(lines(spy)).toEqual([]);
  });
});
