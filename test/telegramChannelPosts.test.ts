import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { Api } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";
import { botHarness, type Call } from "./helpers/telegram.js";
import { chisinauDate } from "../src/telegram/channel.js";
import { findCandidates, pickChecked, pickThree, priceBand, roomsBucket, type Candidate } from "../src/telegram/channelPicks.js";
import {
  arrow, BOT_LINE, dayOf, FB_LINE, parseArgs, picksCaption, PLAN, runChannelPost, weeklyText, type SectorWeek,
} from "../src/telegram/channelPosts.js";
import { noCheck, type Verify } from "../src/telegram/verify.js";
import { ownerStats, statsText } from "../src/telegram/stats.js";
import { ro } from "../src/telegram/i18n/ro.js";

/** A candidate with only what the rules look at. */
const cand = (id: number, zone: string, rooms: number, price: number, extra: Partial<Candidate> = {}): Candidate => ({
  id, zone, rooms, price, property_kind: "apartment", offer_type: "De închiriat lunar", kind_group: "apartments",
  m2: 50, sim_diff_pct: -24, images: ["a.jpg"], link: `https://x/${id}`, ...extra,
} as Candidate);

describe("channel posts: rules and text", () => {
  it("posts rents Mon/Wed/Fri, sales Tue, the week on Sat, nothing Thu/Sun, by the day in Chișinău", () => {
    expect([PLAN.mon, PLAN.tue, PLAN.wed, PLAN.thu, PLAN.fri, PLAN.sat, PLAN.sun])
      .toEqual(["rent", "sale", "rent", null, "rent", "weekly", null]);
    expect(dayOf("2026-12-07")).toBe("mon");
    expect(dayOf("2026-12-12")).toBe("sat");
    // 22:30 UTC on Sunday is already Monday in Chișinău.
    expect(chisinauDate(new Date("2026-12-06T22:30:00Z"))).toBe("2026-12-07");
  });

  it("reads --dry-run and --day; --day only in a dry run", () => {
    expect(parseArgs(["--dry-run", "--day", "sat"])).toEqual({ dryRun: true, day: "sat" });
    expect(parseArgs([])).toEqual({ dryRun: false, day: null });
    expect(parseArgs(["--day", "mon"])).toHaveProperty("error");
    expect(parseArgs(["--dry-run", "--day", "luni"])).toHaveProperty("error");
  });

  it("sorts listings into price bands and rooms buckets", () => {
    expect([300, 301, 500, 501].map((p) => priceBand("r", p))).toEqual([0, 1, 1, 2]);
    expect([60_000, 90_000, 90_001].map((p) => priceBand("s", p))).toEqual([0, 1, 2]);
    expect(roomsBucket({ property_kind: "room", rooms: 1 })).toBe("studio");
    expect(roomsBucket({ property_kind: "apartment", rooms: 0 })).toBe("studio");
    expect(roomsBucket({ property_kind: "apartment", rooms: 4 })).toBe("3+");
  });

  it("picks three sectors, rooms and price bands; relaxes the price bands first, then the rooms, never the sectors", () => {
    const all = [
      cand(1, "Centru", 2, 450), cand(2, "Centru", 1, 250), cand(3, "Botanica", 2, 280),
      cand(4, "Botanica", 1, 600), cand(5, "Ciocana", 3, 700), cand(6, "Râșcani", 3, 250),
    ];
    // 1 (Centru, 2, mid) + 4 (Botanica, 1, high) + 6 (Râșcani, 3+, low): every rule holds.
    expect(pickThree(all, "r")).toMatchObject({ picks: [all[0], all[3], all[5]], relaxed: "none" });

    const samePrice = [cand(1, "Centru", 1, 400), cand(2, "Botanica", 2, 400), cand(3, "Ciocana", 3, 400)];
    expect(pickThree(samePrice, "r")?.relaxed).toBe("price");

    const sameRooms = [cand(1, "Centru", 2, 250), cand(2, "Botanica", 2, 400), cand(3, "Ciocana", 2, 600)];
    expect(pickThree(sameRooms, "r")?.relaxed).toBe("price+rooms");

    const twoSectors = [cand(1, "Centru", 1, 250), cand(2, "Botanica", 2, 400), cand(3, "Centru", 3, 600)];
    expect(pickThree(twoSectors, "r")).toBeNull();
  });

  it("drops listings that fail the live check and picks again; fewer than 3 left means no post", async () => {
    const all = [cand(1, "Centru", 1, 250), cand(2, "Botanica", 2, 400), cand(3, "Ciocana", 3, 600), cand(4, "Buiucani", 3, 650)];
    const checked: number[] = [];
    const verify: Verify = async (l) => {
      const id = Number(l.link.split("/").pop());
      checked.push(id);
      return id === 3 ? "changed" : "ok";
    };
    const pick = await pickChecked(all, "r", verify);
    expect(pick?.picks.map((p) => p.id)).toEqual([1, 2, 4]);
    expect(checked).toEqual([1, 2, 3, 4]); // 1 and 2 aren't read twice
    expect(await pickChecked(all.slice(0, 3), "r", async () => "gone")).toBeNull();
  });

  it("writes the caption: bilingual title, three linked lines, the bot line; never the source site", () => {
    const picks = [
      cand(11, "Botanica", 2, 420, { m2: 54, sim_diff_pct: -24.4 }),
      cand(12, "Centru", 1, 300, { property_kind: "room", m2: 30 }),
      cand(13, "Ciocana", 3, 520, { m2: 70.4, sim_diff_pct: -31 }),
    ];
    const text = picksCaption("r", picks);
    const lines = text.split("\n");
    expect(lines[0]).toBe("<b>3 chirii bune azi · 3 хорошие аренды сегодня</b>");
    expect(lines[2]).toBe('1. <a href="https://rent-radar-front.vercel.app/anunt/11">Botanica · 2 camere · 54 m² · 420 €/lună (−24%)</a>');
    expect(lines[3]).toContain("Centru · garsonieră · 30 m² · 300 €/lună (−24%)");
    expect(lines[4]).toContain("Ciocana · 3 camere · 70 m² · 520 €/lună (−31%)");
    expect(lines.slice(-2)).toEqual([BOT_LINE, FB_LINE]);
    expect(BOT_LINE).toContain("https://t.me/RadarChirii_bot?start=canal");
    expect(FB_LINE).toBe('Urmărește-ne pe Facebook / Мы в Facebook: <a href="https://www.facebook.com/profile.php?id=61597597971491">RentRadar Chirii Chișinău</a>');
    expect(text).not.toMatch(/999/);
    const sale = picksCaption("s", [cand(1, "Botanica", 1, 62000, { offer_type: "Vând" })]);
    expect(sale).toContain("<b>3 apartamente bune de vânzare · 3 выгодные квартиры на продажу</b>");
    expect(sale).toContain("Botanica · 1 cameră · 50 m² · 62 000 € (−24%)");
  });

  it("shows an arrow only with 15+ listings in both weeks and a change of 3% or more", () => {
    const s = (now: number, prev: number | null, nowN = 20, prevN = 20): SectorWeek => ({ zone: "Botanica", rooms: 1, now, nowN, prev, prevN });
    expect(arrow(s(515, 500))).toBe("↑ 3%");
    expect(arrow(s(450, 500))).toBe("↓ 10%");
    expect(arrow(s(510, 500))).toBe("=");
    expect(arrow(s(600, 500, 14))).toBe("");
    expect(arrow(s(600, 500, 20, 14))).toBe("");
    expect(arrow(s(600, null))).toBe("");
  });

  it("writes the week in numbers; with fewer than 3 sectors in a rooms block, nothing", () => {
    const row = (zone: string, rooms: 1 | 2, now: number, prev: number): SectorWeek => ({ zone, rooms, now, nowN: 30, prev, prevN: 30 });
    const rows = [
      row("Centru", 1, 700, 700), row("Botanica", 1, 450, 430), row("Ciocana", 1, 480, 500),
      row("Centru", 2, 1000, 1000), row("Botanica", 2, 550, 550), row("Râșcani", 2, 800, 760),
    ];
    const text = weeklyText(rows, cand(9, "Botanica", 2, 380, { m2: 55 }))!;
    expect(text.split("\n")[0]).toBe("<b>Săptămâna în cifre / Неделя в цифрах</b>");
    expect(text).toContain("<b>1 cameră / 1 комната</b>\nCentru: 700 € =\nBotanica: 450 € ↑ 5%\nCiocana: 480 € ↓ 4%");
    expect(text).toContain("Râșcani: 800 € ↑ 5%");
    expect(text).toContain('<b>Recordul săptămânii / Рекорд недели</b>\n<a href="https://rent-radar-front.vercel.app/anunt/9">Botanica · 2 camere · 55 m² · 380 €/lună (−24%)</a>');
    expect(text.split("\n").slice(-2)).toEqual([BOT_LINE, FB_LINE]);
    expect(text).not.toMatch(/999/);
    expect(weeklyText(rows.slice(0, 5), null)).toBeNull();
    expect(weeklyText(rows, null)).not.toContain("Recordul");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("channel posts with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user, tg_event, tg_channel_post RESTART IDENTITY CASCADE");
  });
  afterEach(() => {
    delete process.env.TELEGRAM_CHANNEL_ID;
  });
  afterAll(() => pool.end());

  const today = chisinauDate();
  const daysAgo = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  let photo = 0;
  const photos = (n = 6) => Array.from({ length: n }, () => `p${photo++}.jpg`);
  const HERE = { lat: 46.98, lon: 28.87 };
  const rent = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, ...HERE, offer: "De închiriat lunar", first_date: daysAgo(40), ...r });
  /** 9 flats at 500 €/month with these rooms, so a cheaper one gets "under". */
  const market = async (rooms: number) => {
    for (let i = 0; i < 9; i++) await rent({ price: 500, rooms, zone: "Botanica" });
  };
  /** A good offer: −24%, 6 photos, first seen 5 days ago. */
  const good = (zone: string, rooms: number, r: Partial<SeedRow> = {}) =>
    rent({ price: 380, zone, rooms, images: photos(), first_date: daysAgo(5), ...r });
  const refresh = () => pool.query("SELECT refresh_listing_card()");

  /** A fake channel recording every call. */
  const fakeChannel = () => {
    const api = new Api("123:test");
    const calls: Call[] = [];
    api.config.use(async (_prev, method, payload: any) => {
      calls.push({ method, payload });
      const msg = (id: number) => ({ message_id: id, date: 0, chat: { id: -1, type: "channel" } });
      return { ok: true, result: (method === "sendMediaGroup" ? [msg(500), msg(501), msg(502)] : msg(600)) as any };
    });
    return { api, calls };
  };

  it("finds only listings that pass every quality rule", async () => {
    await market(1);
    await market(2);
    await market(3);
    const a = await good("Centru", 1);
    const b = await good("Botanica", 2);
    const c = await good("Ciocana", 3);
    await good("Râșcani", 2, { images: photos(4) }); // 4 photos
    await good("Buiucani", 2, { first_date: daysAgo(20) }); // too old
    await good("Durlești", 2); // not a Chișinău sector
    await good("Telecentru", 2, { price: 470 }); // −6%: fair
    await good("Poșta Veche", 2, { price: 180 }); // −64%: no verdict
    await refresh();
    expect((await findCandidates(pool, "r", today)).map((x) => x.id).sort((x, y) => x - y)).toEqual([a, b, c]);
    // Posted in the last 14 days: not again.
    await pool.query("INSERT INTO tg_channel_post (posted_on, kind, message_id, listing_ids) VALUES ($1, 'rent', 1, $2)", [daysAgo(13), [b]]);
    expect((await findCandidates(pool, "r", today)).map((x) => x.id)).not.toContain(b);
    await pool.query("UPDATE tg_channel_post SET posted_on = $1", [daysAgo(14)]);
    expect((await findCandidates(pool, "r", today)).map((x) => x.id)).toContain(b);
    expect(await findCandidates(pool, "s", today)).toEqual([]);
  });

  it("posts a media group with the caption on the first photo, saves it, and posts once a day", async () => {
    await market(1);
    await market(2);
    await market(3);
    const ids = [await good("Centru", 1), await good("Botanica", 2), await good("Ciocana", 3)];
    await refresh();
    const { api, calls } = fakeChannel();
    const o = { today, day: "mon" as const, dryRun: false, chat: "@rentradar_md", verify: noCheck, log: () => {} };
    expect((await runChannelPost(pool, api, o)).status).toBe("posted");
    expect(calls.map((c) => c.method)).toEqual(["sendMediaGroup"]);
    const media = calls[0]!.payload.media;
    expect(media).toHaveLength(3);
    expect(media[0].media).toMatch(/^https:\/\/i\.simpalsmedia\.com\/.+\.jpg$/);
    expect(media[0].caption).toContain("3 chirii bune azi");
    expect(media[0].parse_mode).toBe("HTML");
    expect(media[1].caption).toBeUndefined();
    const saved = (await pool.query("SELECT posted_on::text, kind, message_id, listing_ids FROM tg_channel_post")).rows;
    expect(saved).toEqual([{ posted_on: today, kind: "rent", message_id: 500, listing_ids: expect.arrayContaining(ids) }]);

    calls.length = 0;
    expect((await runChannelPost(pool, api, o)).status).toBe("skipped"); // already posted today
    expect((await runChannelPost(pool, api, { ...o, day: "thu" })).status).toBe("skipped"); // nothing on Thursdays
    expect(calls).toEqual([]);
  });

  it("posts nothing when fewer than 3 pass, or one is gone at the live check; a dry run sends and writes nothing", async () => {
    await market(1);
    await market(2);
    await market(3);
    const a = await good("Centru", 1);
    await good("Botanica", 2);
    await good("Ciocana", 3);
    await refresh();
    const { api, calls } = fakeChannel();
    const gone: Verify = async (l) => (l.link.endsWith(String((await pool.query("SELECT id_extern FROM listing WHERE id = $1", [a])).rows[0].id_extern)) ? "gone" : "ok");
    const o = { today, day: "fri" as const, dryRun: false, chat: "@c", verify: gone, log: () => {} };
    expect((await runChannelPost(pool, api, o)).status).toBe("skipped");
    const lines: string[] = [];
    expect((await runChannelPost(pool, null, { ...o, dryRun: true, verify: noCheck, log: (l) => lines.push(l) })).status).toBe("printed");
    expect(lines.join("\n")).toContain("[media group: 3 photos]");
    expect(calls).toEqual([]);
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_channel_post")).rows[0].n).toBe(0);
  });

  it("posts the week in numbers on Saturday, with the cheapest good 2-room flat as the record", async () => {
    for (const zone of ["Centru", "Botanica", "Ciocana"]) {
      for (let i = 0; i < 5; i++) {
        await rent({ price: 400, rooms: 1, zone, first_date: daysAgo(3) });
        await rent({ price: 500, rooms: 2, zone, first_date: daysAgo(3) });
      }
      for (let i = 0; i < 4; i++) await rent({ price: 500, rooms: 2, zone, first_date: daysAgo(30) });
    }
    const cheap = await good("Râșcani", 2, { price: 370 });
    await good("Buiucani", 2, { price: 390 });
    await refresh();
    const { api, calls } = fakeChannel();
    expect((await runChannelPost(pool, api, { today, day: "sat", dryRun: false, chat: "@c", verify: noCheck, log: () => {} })).status).toBe("posted");
    expect(calls.map((c) => c.method)).toEqual(["sendMessage"]);
    const text: string = calls[0]!.payload.text;
    expect(text).toContain("<b>1 cameră / 1 комната</b>\nCentru: 400 €\nBotanica: 400 €\nCiocana: 400 €");
    expect(text).toContain(`/anunt/${cheap}">Râșcani · 2 camere · 50 m² · 370 €/lună`);
    expect(calls[0]!.payload.link_preview_options).toEqual({ is_disabled: true });
    expect((await pool.query("SELECT kind, listing_ids FROM tg_channel_post")).rows).toEqual([{ kind: "weekly", listing_ids: [cheap] }]);
  });

  it("adds the channel line under results once a day, never in a person's first message", async () => {
    process.env.TELEGRAM_CHANNEL_ID = "@rentradar_md";
    await market(2);
    const id = await good("Centru", 2);
    await refresh();
    const line = "Cele mai bune chirii, în fiecare dimineață: @rentradar_md";

    // A person whose very first update opens a card: no line.
    const first = await botHarness(pool, { id: 901 });
    await first.press(`o:${id}`);
    expect(first.last().text).not.toContain(line);

    const b = await botHarness(pool, { id: 902 });
    await b.say("/start");
    await b.press("c:l:r:0:0:0:0");
    expect(b.last().text.endsWith(`\n\n${line}`)).toBe(true);
    await b.press(`o:${id}`);
    expect(b.last().text).not.toContain(line); // once a day

    const r = await botHarness(pool, { id: 903, language_code: "ru" });
    await r.say("/start");
    await r.press(`o:${id}`);
    expect(r.last().text).toContain("Лучшая аренда каждое утро: @rentradar_md");

    delete process.env.TELEGRAM_CHANNEL_ID; // no channel: no line
    const n = await botHarness(pool, { id: 904 });
    await n.say("/start");
    await n.press(`o:${id}`);
    expect(n.last().text).not.toContain("@rentradar_md");
  });

  it("/stats counts the channel: subscribers, posts in 7 days, people who came from it", async () => {
    await pool.query("INSERT INTO tg_user (chat_id, source) VALUES (1, 'canal'), (2, 'canal'), (3, 'fb')");
    await pool.query("UPDATE tg_user SET created_at = now() - interval '10 days' WHERE chat_id = 1");
    await pool.query(`INSERT INTO tg_channel_post (posted_on, kind, message_id, created_at) VALUES
      ($1, 'rent', 1, now()), ($1, 'welcome', 2, now()), ($2, 'sale', 3, now() - interval '9 days')`, [today, daysAgo(9)]);
    const s = await ownerStats(pool, 42);
    expect(s).toMatchObject({ subscribers: 42, channelPosts7: 1, fromChannel: 2, fromChannel7: 1 });
    expect(statsText(s, ro)).toContain("Canal: 42 abonați · postări în 7 zile: 1 · veniți din canal: 2 (noi în 7 zile: 1)");
    expect(statsText({ ...s, subscribers: null }, ro)).toContain("Canal: – abonați");
  });
});
