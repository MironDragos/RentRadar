import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type pg from "pg";
import { Api, GrammyError } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { isBlocked } from "../src/telegram/send.js";
import { fmt, langFromTelegram, plural, t } from "../src/telegram/i18n/index.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";
import { menuAction, menuKeyboard } from "../src/telegram/keyboards.js";
import { parseSource } from "../src/telegram/source.js";
import { logEvent, touchUser } from "../src/telegram/users.js";
import { ownerStats, statsText } from "../src/telegram/stats.js";
import { announce } from "../src/telegram/announce.js";
import { createBot } from "../src/telegram/bot.js";

// ── Pure parts ────────────────────────────────────────────────────────────

describe("bot i18n", () => {
  it("starts people whose Telegram is in Russian, Ukrainian or Belarusian in Russian", () => {
    for (const c of ["ru", "uk", "be", "ru-RU", "UK"]) expect(langFromTelegram(c), c).toBe("ru");
    for (const c of ["ro", "en", "", undefined]) expect(langFromTelegram(c), String(c)).toBe("ro");
  });

  it("falls back to Romanian for people without a language (v1 users)", () => {
    expect(t(null)).toBe(t("ro"));
    expect(t(undefined)).toBe(ro);
    expect(t("ru").menu.check).toBe("Проверить цену");
  });

  it("has every Romanian text in Russian too, none empty", () => {
    const walk = (a: any, b: any, path: string) => {
      for (const k of Object.keys(a)) {
        expect(b, path + k).toHaveProperty(k);
        if (typeof a[k] === "object") walk(a[k], b[k], `${path}${k}.`);
        else expect(String(b[k]).trim(), path + k).not.toBe("");
      }
    };
    walk(ro, ru, "");
  });

  it("never names the source site in a text", () => {
    const all = (o: any): string[] => (typeof o === "string" ? [o] : Object.values(o).flatMap(all));
    for (const d of [ro, ru]) for (const s of all(d)) expect(s).not.toMatch(/999/);
  });

  it("uses the owner's greeting", () => {
    expect(ro.start.greeting).toBe(
      "RentRadar compară prețul fiecărei locuințe din Chișinău cu apartamente asemănătoare. " +
        "Așa vezi dacă o ofertă e bună, corectă sau prea scumpă, și găsești cele mai avantajoase oferte de pe piață.\n\n" +
        "În meniul de jos găsești tot ce poți face, fie că închiriezi, cumperi sau doar vrei să știi cum stă piața. " +
        "Fiecare buton te duce pas cu pas, fără comenzi de scris.",
    );
    expect(ru.start.greeting).toContain("ничего не нужно печатать");
  });

  it("fits Telegram's limits for descriptions and commands", () => {
    for (const d of [ro, ru]) {
      expect(d.description.length).toBeLessThanOrEqual(512);
      expect(d.shortDescription.length).toBeLessThanOrEqual(120);
      expect(d.commands.map((c) => c.command)).toEqual(["start", "verifica", "cauta", "buget", "urmarite", "limba", "ajutor"]);
    }
  });

  it("fills placeholders and picks plural forms", () => {
    expect(fmt("{n} zile", { n: 3 })).toBe("3 zile");
    expect(plural("ro", 21, ["zi", "zile", "de zile"])).toBe("de zile");
    expect(plural("ru", 22, ["день", "дня", "дней"])).toBe("дня");
  });
});

describe("menu", () => {
  it("has the spec's layout in both languages", () => {
    const rows = (lang: "ro" | "ru") => menuKeyboard(lang).keyboard.map((r) => r.map((b: any) => b.text ?? b));
    expect(rows("ro")).toEqual([["Verifică un preț", "Caută acum"], ["Bugetul meu", "Urmărite"], ["Limba: RU"]]);
    expect(rows("ru")).toEqual([["Проверить цену", "Искать сейчас"], ["Мой бюджет", "Отслеживаемые"], ["Язык: RO"]]);
  });

  it("knows each button in either language", () => {
    expect(menuAction("Caută acum")).toBe("search");
    expect(menuAction("Искать сейчас")).toBe("search");
    expect(menuAction("Язык: RO")).toBe("switchLang");
    expect(menuAction("Мой бюджет")).toBe("budget");
    expect(menuAction("salut")).toBeNull();
  });
});

describe("deep-link sources", () => {
  it("keeps clean tags and replaces anything else with 'other'", () => {
    expect(parseSource("tiktok_bio")).toBe("tiktok_bio");
    for (const bad of ["Hello World!", "a".repeat(33), "🙂", "FB"]) expect(parseSource(bad), bad).toBe("other");
    expect(parseSource("")).toBeNull();
    expect(parseSource(undefined)).toBeNull();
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

// ── With the database ─────────────────────────────────────────────────────

type Call = { method: string; payload: any };

/** A fake Telegram API: records every call; chats in `blocked` answer 403. */
function fakeApi(target: { api: Api }, calls: Call[], blocked: number[] = []) {
  target.api.config.use(async (_prev, method, payload: any) => {
    calls.push({ method, payload });
    if (blocked.includes(Number(payload?.chat_id))) {
      throw new GrammyError("x", { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, method, payload);
    }
    const me = { id: 123, is_bot: true, first_name: "RR", username: "rr_bot", can_join_groups: false,
      can_read_all_group_messages: false, supports_inline_queries: false };
    const msg = { message_id: 1, date: 0, chat: { id: payload?.chat_id ?? 42, type: "private" } };
    return { ok: true, result: (method === "getMe" ? me : /^(answerCallbackQuery|set)/.test(method) ? true : msg) as any };
  });
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("telegram with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE tg_user, tg_event RESTART IDENTITY CASCADE");
  });
  afterEach(() => {
    delete process.env.ADMIN_CHAT_ID;
  });
  afterAll(() => pool.end());

  const one = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0];

  it("creates a user once, keeping the first source and language", async () => {
    expect(await touchUser(pool, { chat_id: 1, language_code: "uk", source: "fb" })).toEqual({ lang: "ru", isNew: true });
    await pool.query("UPDATE tg_user SET active = false WHERE chat_id = 1");
    expect(await touchUser(pool, { chat_id: 1, language_code: "ro", source: "ig" })).toEqual({ lang: "ru", isNew: false });
    expect(await one("SELECT source, lang, active, last_seen_at IS NOT NULL AS seen FROM tg_user")).toEqual({
      source: "fb", lang: "ru", active: true, seen: true,
    });
  });

  it("gives Romanian to v1 users who never chose a language", async () => {
    await pool.query("INSERT INTO tg_user (chat_id) VALUES (5)");
    expect(await touchUser(pool, { chat_id: 5, language_code: "ru" })).toEqual({ lang: "ru", isNew: false });
    // A v1 row has lang NULL until now; touchUser fills it from Telegram once.
    expect((await one("SELECT lang FROM tg_user WHERE chat_id = 5")).lang).toBe("ru");
  });

  it("counts users, sources, uses and checks for /stats", async () => {
    await touchUser(pool, { chat_id: 1, source: "fb" });
    await touchUser(pool, { chat_id: 2 });
    await touchUser(pool, { chat_id: 3, source: "fb" });
    await pool.query("UPDATE tg_user SET created_at = now() - interval '10 days', last_seen_at = now() - interval '10 days' WHERE chat_id IN (1, 2)");
    await logEvent(pool, 1, "check", { in_db: true, warnings: [] });
    await logEvent(pool, 2, "check", { in_db: false, warnings: ["cheap_new"] });
    await logEvent(pool, 2, "search", { svc: "r" });
    const s = await ownerStats(pool);
    expect(s).toMatchObject({
      users: 3, new7: 1, active7: 1,
      bySource: [{ source: "fb", n: 2 }, { source: null, n: 1 }],
      uses7: [{ kind: "check", n: 2 }, { kind: "search", n: 1 }],
      checks7: 2, checksInDb: 1, checksWarned: 1, watches: null,
    });
    const text = statsText(s, ro);
    expect(text).toContain("• direct: 1");
    expect(text.match(/50%/g)).toHaveLength(2);
  });

  it("announces the new bot once, in each person's language", async () => {
    await touchUser(pool, { chat_id: 1 });
    await touchUser(pool, { chat_id: 2, language_code: "ru" });
    await touchUser(pool, { chat_id: 3 });
    const calls: Call[] = [];
    const api = new Api("123:test");
    fakeApi({ api }, calls, [3]);
    process.env.TG_SEND_GAP_MS = "0";
    expect(await announce(pool, api)).toEqual({ sent: 2, blocked: 1, failed: 0, skipped: 0 });
    expect(calls.find((c) => c.payload.chat_id === "2")!.payload.text).toBe(ru.announce);
    expect((await one("SELECT active FROM tg_user WHERE chat_id = 3")).active).toBe(false);
    expect(await announce(pool, api)).toEqual({ sent: 0, blocked: 0, failed: 0, skipped: 2 });
  });

  // ── The bot itself, driven with fake updates ───────────────────────────

  async function botWith(from: { id: number; language_code?: string }) {
    const calls: Call[] = [];
    const bot = createBot(pool, "123:test");
    fakeApi(bot, calls);
    await bot.init(); // on the webhook, webhookCallback does this
    const user = { is_bot: false, first_name: "Ana", ...from };
    const chat = { id: from.id, type: "private" as const, first_name: "Ana" };
    let u = 1;
    const say = (text: string) =>
      bot.handleUpdate({
        update_id: u++,
        message: {
          message_id: u, date: 0, chat, from: user, text,
          ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }] } : {}),
        },
      } as any);
    const press = (data: string) =>
      bot.handleUpdate({
        update_id: u++,
        callback_query: { id: String(u), from: user, chat_instance: "c", data,
          message: { message_id: 5, date: 0, chat, from: { id: 123, is_bot: true, first_name: "RR" }, text: "menu" } },
      } as any);
    const sent = () => calls.filter((c) => /^(send|edit)/.test(c.method));
    const last = () => sent().at(-1)!.payload;
    return { calls, say, press, sent, last };
  }

  const menuRows = (payload: any) => payload.reply_markup.keyboard.map((r: any[]) => r.map((b) => b.text ?? b));

  it("starts in the person's language, saves the deep-link source, and switches language", async () => {
    const b = await botWith({ id: 42, language_code: "ru" });
    await b.say("/start fb_ads");
    expect(b.last().text).toBe(ru.start.greeting);
    expect(b.last().reply_markup.inline_keyboard[0].map((x: any) => [x.text, x.callback_data])).toEqual([
      ["Română", "l:ro"], ["Русский ✓", "l:ru"],
    ]);
    expect(await one("SELECT source, lang FROM tg_user WHERE chat_id = 42")).toEqual({ source: "fb_ads", lang: "ru" });

    b.calls.length = 0;
    await b.press("l:ro");
    expect(b.sent()[0]!.method).toBe("editMessageText");
    expect(b.sent()[0]!.payload.text).toBe(ro.start.greeting);
    expect(b.sent()[0]!.payload.reply_markup.inline_keyboard[0][0].text).toBe("Română ✓");
    expect(b.last().text).toBe(ro.start.langPicked);
    expect(menuRows(b.last())).toEqual([["Verifică un preț", "Caută acum"], ["Bugetul meu", "Urmărite"], ["Limba: RU"]]);
    expect((await one("SELECT lang FROM tg_user WHERE chat_id = 42")).lang).toBe("ro");

    // A second deep link doesn't replace the first source.
    await b.say("/start tiktok");
    expect((await one("SELECT source FROM tg_user WHERE chat_id = 42")).source).toBe("fb_ads");

    const events = await pool.query("SELECT kind, payload FROM tg_event ORDER BY id");
    expect(events.rows).toEqual([
      { kind: "start", payload: { source: "fb_ads" } },
      { kind: "lang", payload: { lang: "ro" } },
      { kind: "start", payload: { source: "tiktok" } },
    ]);
  });

  it("answers menu buttons in either language, and switches language from the menu", async () => {
    const b = await botWith({ id: 42 });
    await b.say("/start");
    await b.say("Искать сейчас"); // an old Russian keyboard still on screen
    expect(b.last().text).toContain("încă în lucru");
    await b.say("Limba: RU");
    expect(b.last().text).toBe(ru.start.langPicked);
    expect(menuRows(b.last())[1]).toEqual(["Мой бюджет", "Отслеживаемые"]);
    await b.say("/cauta");
    expect(b.last().text).toContain("ещё в работе");
    await b.say("/buget");
    expect(b.last().text).toContain("ещё в работе");
    await b.say("ceva oarecare");
    expect(b.last().text).toBe(ru.menu.hint);
  });

  it("answers v1 buttons as no longer active, in the person's language", async () => {
    const b = await botWith({ id: 42, language_code: "ru" });
    for (const old of ["w:s:bo", "d:12", "x"]) {
      await b.press(old);
      const answer = b.calls.filter((c) => c.method === "answerCallbackQuery").at(-1)!;
      expect(answer.payload.text, old).toBe(ru.oldButton);
    }
  });

  it("speaks Romanian to v1 users without a language", async () => {
    await pool.query("INSERT INTO tg_user (chat_id) VALUES (42)");
    const b = await botWith({ id: 42 }); // no language_code from Telegram
    await b.say("Caută acum");
    expect(b.last().text).toContain("încă în lucru");
  });

  it("shows /stats to the owner only", async () => {
    process.env.ADMIN_CHAT_ID = "42";
    const owner = await botWith({ id: 42 });
    await owner.say("/stats");
    expect(owner.last().text).toContain("Utilizatori: 1");
    const other = await botWith({ id: 7 });
    await other.say("/stats");
    expect(other.last().text).toBe(ro.menu.hint);
  });
});
