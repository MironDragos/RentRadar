import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { GrammyError, type Api } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { addDrop, seed } from "./helpers/seed.js";
import { isBlocked } from "../src/telegram/send.js";
import { parseMenu, toAlertRow } from "../src/telegram/menu.js";
import { describeAlert, listingText, num, type AlertListing } from "../src/telegram/format.js";
import { planAlerts, runCheck, sendAlerts } from "../src/telegram/alerts.js";
import type { Check } from "../src/telegram/verify.js";
import type { PendingRow } from "../src/telegram/repo.js";
import { createBot } from "../src/telegram/bot.js";

// ── Pure parts ────────────────────────────────────────────────────────────

describe("telegram menu", () => {
  it("walks the steps", () => {
    expect(parseMenu("w")).toEqual({ step: "offer" });
    expect(parseMenu("w:s")).toEqual({ step: "zone", offer: "s" });
    expect(parseMenu("w:s:bo")).toEqual({ step: "rooms", offer: "s", zone: "bo" });
    expect(parseMenu("w:s:bo:2")).toEqual({ step: "price", offer: "s", zone: "bo", rooms: 2 });
    expect(parseMenu("w:s:bo:2:75000")).toEqual({
      step: "done",
      choice: { offer: "s", zone: "bo", rooms: 2, maxPrice: 75000 },
    });
  });

  it("refuses anything else", () => {
    for (const bad of ["", "x", "w:q", "w:s:zz", "w:s:bo:7", "w:s:bo:2:123", "w:r:bo:2:75000", "w:s:bo:2:0:extra"]) {
      expect(parseMenu(bad), bad).toBeNull();
    }
  });

  it("stores 'any' as NULL", () => {
    expect(toAlertRow({ offer: "r", zone: "al", rooms: 0, maxPrice: 0 })).toEqual({
      offer_type: "De închiriat lunar", zone: null, rooms: null, max_price: null,
    });
    expect(toAlertRow({ offer: "s", zone: "ra", rooms: 4, maxPrice: 100000 })).toEqual({
      offer_type: "Vând", zone: "Râșcani", rooms: 4, max_price: 100000,
    });
  });
});

describe("telegram text", () => {
  it("describes an alert", () => {
    expect(describeAlert({ offer_type: "Vând", zone: "Botanica", rooms: 2, max_price: "75000.00" }))
      .toBe("Cumpărare · Botanica · 2 camere · până la 75 000 €");
    expect(describeAlert({ offer_type: "De închiriat lunar", zone: null, rooms: 4, max_price: null }))
      .toBe("Chirie · tot Chișinăul · 4+ camere · orice preț");
  });

  it("formats a sale listing and escapes HTML", () => {
    const l: AlertListing = {
      id: 1, offer_type: "Vând", property_kind: "apartment", zone: "<b>", rooms: 1, floor: 3, total_floors: 9,
      m2: "40.0", price: "48000.00", sim_median: "1500.00", sim_diff_pct: "-20.0", link: "https://999.md/ro/1", images: null,
    };
    expect(listingText(l)).toBe(
      "<b>Apartament cu 1 cameră, &lt;b&gt;</b>\n40 m² · etaj 3/9\n<b>48 000 €</b> · 1 200 €/m²\n" +
        "Cu 20% sub anunțurile asemănătoare (median 1 500 €/m²)",
    );
    expect(num(1234567)).toBe("1 234 567");
  });

  it("says when a listing just got cheaper", () => {
    const base: AlertListing = {
      id: 1, offer_type: "De închiriat lunar", property_kind: "apartment", zone: "Centru", rooms: 2, floor: null,
      total_floors: null, m2: "60", price: "450.00", sim_median: "600.00", sim_diff_pct: "-25.0",
      link: "https://999.md/ro/1", images: null,
    };
    expect(listingText({ ...base, recent_drop: "50.00" })).toContain("Ieftinit cu 50 €/lună (era 500 €/lună)");
    expect(listingText({ ...base, recent_drop: null })).not.toContain("Ieftinit");
    expect(listingText(base)).not.toContain("Ieftinit");
  });
});

describe("unreachable chats", () => {
  const err = (code: number, description: string) =>
    new GrammyError("x", { ok: false, error_code: code, description }, "sendMessage", {});
  it("treats blocked bots and deleted chats as unreachable, nothing else", () => {
    expect(isBlocked(err(403, "Forbidden: bot was blocked by the user"))).toBe(true);
    expect(isBlocked(err(400, "Bad Request: chat not found"))).toBe(true);
    expect(isBlocked(err(400, "Bad Request: wrong file identifier"))).toBe(false);
    expect(isBlocked(err(429, "Too Many Requests"))).toBe(false);
    expect(isBlocked(new Error("network"))).toBe(false);
  });
});

const row = (chat: string, id: number, diff: number, u: Partial<PendingRow> = {}): PendingRow => ({
  chat_id: chat, paid: false, alerts_sent: 0, limit_notified: false,
  id, offer_type: "Vând", property_kind: "apartment", zone: "Botanica", rooms: 2, floor: 1, total_floors: 5,
  m2: 50, price: 50000, sim_median: 1200, sim_diff_pct: diff, link: "https://999.md/ro/x", images: null, ...u,
});

describe("planAlerts", () => {
  it("sends the best deals first, at most 10 per run", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => row("1", i + 1, -10 - i, { paid: true }));
    const [p] = await planAlerts(rows);
    expect(p!.send.map((r) => r.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(p!.leftOver).toBe(2);
    expect(p!.notifyLimit).toBe(false);
  });

  it("stops free users at their quota and tells them once", async () => {
    const rows = [1, 2, 3].map((id) => row("1", id, -15, { alerts_sent: 8 }));
    expect((await planAlerts(rows))[0]).toMatchObject({ leftOver: 1, notifyLimit: true });
    expect((await planAlerts(rows))[0]!.send).toHaveLength(2);

    const done = [1].map((id) => row("1", id, -15, { alerts_sent: 10, limit_notified: true }));
    expect((await planAlerts(done))[0]).toMatchObject({ send: [], notifyLimit: false });
  });

  it("skips deals that fail the live check and takes the next ones", async () => {
    // Best deals are ids 12, 11, 10...; 12 is gone, 11 changed, 10 unknown (999.md didn't answer).
    const rows = Array.from({ length: 12 }, (_, i) => row("1", i + 1, -10 - i, { paid: true }));
    const verdicts: Record<number, Check> = { 12: "gone", 11: "changed", 10: "unknown" };
    const [p] = await planAlerts(rows, async (l) => verdicts[l.id] ?? "ok");
    expect(p!.send.map((r) => r.id)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(p!.rejected).toBe(2);
    expect(p!.leftOver).toBe(0);
  });
});

describe("runCheck", () => {
  const l = (id: number) => row("1", id, -25);
  it("checks each listing once, and stops checking when 999.md keeps not answering", async () => {
    let calls = 0;
    const { check, stats } = runCheck(async (x) => (calls++, x.id === 1 ? "gone" : "unknown"));
    expect(await check(l(1))).toBe("gone");
    expect(await check(l(1))).toBe("gone"); // cached
    for (let id = 2; id <= 8; id++) await check(l(id));
    expect(calls).toBe(6); // 1, then 2..6 unknown -> stop
    expect(stats).toMatchObject({ checked: 6, gone: 1, unknown: 5 });
  });

  it("stops at the per-run limit", async () => {
    const { check, stats } = runCheck(async () => "ok", 2);
    for (let id = 1; id <= 4; id++) await check(l(id));
    expect(stats.checked).toBe(2);
  });
});

// ── With the database ─────────────────────────────────────────────────────

/** A fake Telegram API that records every call. */
function fakeApi(opts: { blocked?: string[] } = {}) {
  const calls: { method: string; chat: string; text?: string }[] = [];
  const reply = (method: string) => async (chat: number | string, text?: string, o?: any) => {
    if (opts.blocked?.includes(String(chat))) {
      throw new GrammyError("blocked", { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, method, {});
    }
    calls.push({ method, chat: String(chat), text: method === "sendPhoto" ? o?.caption : text });
    return { message_id: 1 };
  };
  const api = { sendMessage: reply("sendMessage"), sendPhoto: reply("sendPhoto") } as unknown as Api;
  return { api, calls };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("telegram with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  /** 9 flats at 1000 €/m² in Botanica, so a cheaper one gets an "under" verdict. */
  const market = async () => {
    for (let i = 0; i < 9; i++) await seed(pool, { price: 50000, m2: 50 });
  };
  const refresh = () => pool.query("SELECT refresh_listing_card()");
  const user = async (chat: number, extra = "") => {
    await pool.query(`INSERT INTO tg_user (chat_id) VALUES ($1)`, [chat]);
    if (extra) await pool.query(`UPDATE tg_user SET ${extra} WHERE chat_id = $1`, [chat]);
  };
  const alert = (chat: number, zone: string | null, rooms: number | null, max: number | null, created = "now()") =>
    pool.query(
      `INSERT INTO tg_alert (chat_id, offer_type, zone, rooms, max_price, created_at)
       VALUES ($1, 'Vând', $2, $3, $4, ${created})`,
      [chat, zone, rooms, max],
    );

  it("sends a new deal once, to the people whose alert it matches", async () => {
    await market();
    const deal = await seed(pool, { price: 40000, m2: 50 }); // 800 €/m², 20% under
    await seed(pool, { price: 40000, m2: 50, zone: "Ciocana" }); // other zone, no verdict anyway
    await refresh();

    await user(1);
    await alert(1, "Botanica", 2, 45000);
    await user(2);
    await alert(2, "Centru", null, null); // wrong zone
    await user(3);
    await alert(3, null, 2, 30000); // too cheap a limit

    const { api, calls } = fakeApi();
    const s = await sendAlerts(pool, api);
    expect(s).toMatchObject({ people: 1, sent: 1, blocked: 0, failed: 0 });
    expect(calls.map((c) => c.chat)).toEqual(["1", "1"]); // intro + listing
    expect(calls[1]!.text).toContain("Cu 20% sub");

    const sent = await pool.query("SELECT chat_id::int, listing_id FROM tg_sent");
    expect(sent.rows).toEqual([{ chat_id: 1, listing_id: deal }]);

    // Next run: nothing new.
    expect(await sendAlerts(pool, fakeApi().api)).toMatchObject({ people: 0, sent: 0 });
  });

  it("skips old listings, paused people and blocked people", async () => {
    await market();
    await seed(pool, { price: 40000, m2: 50, first_date: "2020-01-01" }); // old
    const fresh = await seed(pool, { price: 40000, m2: 50 });
    await refresh();

    await user(1, "paused = true");
    await alert(1, null, null, null);
    await user(2);
    await alert(2, null, null, null);
    await user(3);
    await alert(3, null, null, null);

    const { api, calls } = fakeApi({ blocked: ["3"] });
    const s = await sendAlerts(pool, api);
    expect(s).toMatchObject({ people: 2, sent: 1, blocked: 1 });
    expect(new Set(calls.map((c) => c.chat))).toEqual(new Set(["2"]));
    const sent = await pool.query("SELECT listing_id FROM tg_sent WHERE chat_id = 2");
    expect(sent.rows).toEqual([{ listing_id: fresh }]);
    const u3 = await pool.query("SELECT active FROM tg_user WHERE chat_id = 3");
    expect(u3.rows[0].active).toBe(false);
  });

  it("sends an old listing that got cheaper today, and says by how much", async () => {
    await market();
    const id = await seed(pool, { price: 40000, m2: 50, first_date: "2026-01-10" });
    await addDrop(pool, id, 45000, 40000);
    await refresh();
    await user(1);
    await alert(1, null, null, null);

    const { api, calls } = fakeApi();
    expect(await sendAlerts(pool, api)).toMatchObject({ sent: 1 });
    expect(calls[1]!.text).toContain("Ieftinit cu 5 000 € (era 45 000 €)");
  });

  it("sends the same flat once, even when it is posted many times, also on a later night", async () => {
    await market();
    const copy = { price: 38000, m2: 50, floor: 4 }; // 24% under
    const a = await seed(pool, copy);
    const b = await seed(pool, copy);
    await refresh();
    await user(1);
    await alert(1, null, null, null);

    const first = fakeApi();
    expect(await sendAlerts(pool, first.api)).toMatchObject({ sent: 1 });
    const sent = await pool.query("SELECT listing_id FROM tg_sent WHERE chat_id = 1");
    expect(sent.rows).toEqual([{ listing_id: Math.max(a, b) }]); // the newest ad stands for the flat

    // A third copy of the ad appears the next night: still the same flat.
    await seed(pool, copy);
    await refresh();
    const next = fakeApi();
    expect(await sendAlerts(pool, next.api)).toMatchObject({ people: 0, sent: 0 });
  });

  it("only sends clear deals of whole apartments", async () => {
    await market();
    await seed(pool, { price: 42500, m2: 50 }); // 15% under: a deal on the site, not for alerts
    await seed(pool, { price: 11000, m2: 15, kind: "room" }); // a room in a dorm, 27% under other rooms
    for (let i = 0; i < 9; i++) await seed(pool, { price: 15000, m2: 15, kind: "room" });
    await refresh();
    const under = await pool.query("SELECT property_kind, sim_diff_pct::float AS d FROM listing_card WHERE verdict = 'under' ORDER BY 1");
    expect(under.rows).toEqual([{ property_kind: "apartment", d: -15 }, { property_kind: "room", d: expect.any(Number) }]);

    await user(1);
    await alert(1, null, null, null);
    expect(await sendAlerts(pool, fakeApi().api)).toMatchObject({ people: 0, sent: 0 });
  });

  it("drops a deal that is gone from 999.md and counts the check", async () => {
    await market();
    const gone = await seed(pool, { price: 36000, m2: 50 }); // 28% under: best, but removed
    const fine = await seed(pool, { price: 39000, m2: 50, floor: 7 });
    await refresh();
    await user(1);
    await alert(1, null, null, null);

    const { api, calls } = fakeApi();
    const s = await sendAlerts(pool, api, async (l) => (l.id === gone ? "gone" : "ok"));
    expect(s).toMatchObject({ sent: 1, checked: 2, gone: 1 });
    expect(calls).toHaveLength(2); // intro + the listing that is still online
    const sent = await pool.query("SELECT listing_id FROM tg_sent");
    expect(sent.rows).toEqual([{ listing_id: fine }]);
  });

  it("does not send listings found before the alert was made", async () => {
    await market();
    await seed(pool, { price: 40000, m2: 50, first_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10) });
    await refresh();
    await user(1);
    await alert(1, null, null, null); // made today: yesterday's deal is not "new" for it
    expect(await sendAlerts(pool, fakeApi().api)).toMatchObject({ sent: 0 });
  });

  it("counts free alerts and stops at the quota", async () => {
    await market();
    for (let i = 0; i < 3; i++) await seed(pool, { price: 39000 + i * 100, m2: 50 }); // 21-22% under
    await refresh();
    await user(1, "alerts_sent = 9");
    await alert(1, null, null, null);

    const { api, calls } = fakeApi();
    expect(await sendAlerts(pool, api)).toMatchObject({ sent: 1 });
    expect(calls.at(-1)!.text).toContain("Ai folosit alertele gratuite");
    const u = await pool.query("SELECT alerts_sent, limit_notified FROM tg_user WHERE chat_id = 1");
    expect(u.rows[0]).toEqual({ alerts_sent: 10, limit_notified: true });

    // Quota used up and already told: nothing more.
    const again = fakeApi();
    expect(await sendAlerts(pool, again.api)).toMatchObject({ sent: 0 });
    expect(again.calls).toEqual([]);
  });

  // ── The bot itself, driven with fake updates ───────────────────────────

  it("creates, previews, lists and deletes an alert through the buttons", async () => {
    await market();
    const deal = await seed(pool, { price: 40000, m2: 50, rooms: 2 });
    await refresh();

    const calls: { method: string; payload: any }[] = [];
    const bot = createBot(pool, "123:test");
    bot.api.config.use(async (_prev, method, payload) => {
      calls.push({ method, payload });
      const me = { id: 123, is_bot: true, first_name: "RR", username: "rr_bot", can_join_groups: false,
        can_read_all_group_messages: false, supports_inline_queries: false };
      const msg = { message_id: 1, date: 0, chat: { id: 42, type: "private" } };
      return { ok: true, result: (method === "getMe" ? me : method === "answerCallbackQuery" ? true : msg) as any };
    });
    await bot.init(); // on the webhook, webhookCallback does this

    const from = { id: 42, is_bot: false, first_name: "Ana", username: "ana" };
    const chat = { id: 42, type: "private" as const, first_name: "Ana" };
    let u = 1;
    const command = (text: string) =>
      bot.handleUpdate({
        update_id: u++,
        message: { message_id: u, date: 0, chat, from, text, entities: [{ type: "bot_command", offset: 0, length: text.length }] },
      } as any);
    const press = (data: string) =>
      bot.handleUpdate({
        update_id: u++,
        callback_query: { id: String(u), from, chat_instance: "c", data,
          message: { message_id: 5, date: 0, chat, from: { id: 123, is_bot: true, first_name: "RR" }, text: "menu" } },
      } as any);
    const texts = () => calls.filter((c) => /^(send|edit)/.test(c.method)).map((c) => c.payload.text ?? c.payload.caption);

    await command("/start");
    expect(texts().at(-1)).toContain("Salut!");

    for (const step of ["w", "w:s", "w:s:bo", "w:s:bo:2"]) await press(step);
    expect(texts().at(-1)).toBe("Până la ce preț?");

    calls.length = 0;
    await press("w:s:bo:2:50000");
    expect(texts()[0]).toBe("Alertă salvată:\nCumpărare · Botanica · 2 camere · până la 50 000 €\n\nTe anunț când apare ceva nou.");
    expect(texts()[1]).toContain("o ofertă sub piață");
    expect(texts()[2]).toContain("Cu 20% sub");

    // Shown in the preview: not sent again after the next run, and not counted.
    const sent = await pool.query("SELECT listing_id FROM tg_sent WHERE chat_id = 42");
    expect(sent.rows).toEqual([{ listing_id: deal }]);
    expect((await pool.query("SELECT alerts_sent FROM tg_user")).rows[0].alerts_sent).toBe(0);

    // A free user can't save a second alert.
    calls.length = 0;
    await press("w:r:al:0:0");
    expect(texts()[0]).toContain("În varianta gratuită");

    calls.length = 0;
    await command("/alertele_mele");
    expect(texts()[0]).toContain("1. Cumpărare · Botanica");
    const del = calls[0]!.payload.reply_markup.inline_keyboard[0][0].callback_data;
    await press(del);
    expect(texts().at(-1)).toBe("Nu ai nicio alertă.");
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_alert")).rows[0].n).toBe(0);

    // Someone else's alert id can't be deleted.
    await pool.query("INSERT INTO tg_user (chat_id) VALUES (7)");
    const other = await pool.query("INSERT INTO tg_alert (chat_id, offer_type) VALUES (7, 'Vând') RETURNING id");
    await press(`d:${other.rows[0].id}`);
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_alert")).rows[0].n).toBe(1);

    await command("/stop");
    expect((await pool.query("SELECT paused FROM tg_user WHERE chat_id = 42")).rows[0].paused).toBe(true);
  });
});
