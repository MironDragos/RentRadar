import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type pg from "pg";
import { Api, GrammyError } from "grammy";
import { botHarness, fakeApi, type Call } from "./helpers/telegram.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";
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

describe("bot info from the environment", () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });
  const info = { id: 777, is_bot: true, first_name: "RentRadar", username: "env_bot", can_join_groups: false,
    can_read_all_group_messages: false, supports_inline_queries: false };
  /** Inits the bot and handles an update that touches no handler (and no database). */
  const run = async () => {
    const calls: Call[] = [];
    const bot = createBot({} as pg.Pool, "123:test");
    fakeApi(bot, calls);
    await bot.init();
    await bot.handleUpdate({ update_id: 1, channel_post: { message_id: 1, date: 0, chat: { id: -1, type: "channel", title: "c" }, text: "x" } } as any);
    return { bot, methods: calls.map((c) => c.method) };
  };

  it("skips getMe when TELEGRAM_BOT_INFO is set", async () => {
    process.env.TELEGRAM_BOT_INFO = JSON.stringify(info);
    const { bot, methods } = await run();
    expect(methods).not.toContain("getMe");
    expect(bot.botInfo.username).toBe("env_bot");
  });

  it("asks Telegram when it is missing or not valid", async () => {
    delete process.env.TELEGRAM_BOT_INFO;
    expect((await run()).methods).toContain("getMe");
    process.env.TELEGRAM_BOT_INFO = "{not json";
    expect((await run()).methods).toContain("getMe");
    process.env.TELEGRAM_BOT_INFO = JSON.stringify({ first_name: "no id" });
    expect((await run()).methods).toContain("getMe");
  });
});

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
    // Except the answer to a link from elsewhere (owner decision, 2026-12-06).
    const { badLink: _ro, ...roCheck } = ro.check;
    const { badLink: _ru, ...ruCheck } = ru.check;
    for (const d of [{ ...ro, check: roCheck }, { ...ru, check: ruCheck }]) for (const s of all(d)) expect(s).not.toMatch(/999/);
    expect(ro.check.badLink).toBe("Deocamdată verific doar anunțurile de pe 999.md. Trimite-mi un link de acolo.");
    expect(ru.check.badLink).toBe("Пока я проверяю только объявления с 999.md. Пришли ссылку оттуда.");
  });

  it("uses the owner's greeting", () => {
    expect(fmt(ro.start.greeting, { example: "2 camere Botanica 400" })).toBe(
      "RentRadar găsește cele mai avantajoase oferte de locuințe din Chișinău. " +
        "Compară prețul fiecărei oferte cu apartamente asemănătoare, așa că vezi imediat dacă e bună, corectă sau prea scumpă.\n\n" +
        "Cum îl folosești:\n" +
        "• Scrie ce cauți, de exemplu „2 camere Botanica 400”, și îți arăt cele mai bune oferte.\n" +
        "• Trimite link-ul unui anunț și îți spun dacă prețul e bun.\n" +
        "• Sau alege din meniul de jos.",
    );
    expect(fmt(ru.start.greeting, { example: "2 комнаты Ботаника 400" })).toBe(
      "RentRadar находит самые выгодные предложения жилья в Кишинёве. " +
        "Он сравнивает цену каждого предложения с похожими квартирами, так что ты сразу видишь, хорошая ли цена, нормальная или завышенная.\n\n" +
        "Как пользоваться:\n" +
        "• Напиши, что ищешь, например «2 комнаты Ботаника 400», и я покажу лучшие предложения.\n" +
        "• Пришли ссылку на объявление, и я скажу, хорошая ли цена.\n" +
        "• Или выбери в меню внизу.",
    );
    // Help and the description no longer say there is nothing to type.
    for (const d of [ro, ru]) {
      expect(d.help).toContain("{example}");
      expect(`${d.description} ${d.help}`).not.toMatch(/fără comenzi|nimic de scris|ничего не нужно печатать|только кнопк/);
    }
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
    expect(rows("ro")).toEqual([["Verifică un preț", "Caută acum"], ["Bugetul meu", "Urmărite"]]);
    expect(rows("ru")).toEqual([["Проверить цену", "Найти выгодные"], ["Мой бюджет", "Отслеживаемые"]]);
    // The language is changed with /limba, which help mentions.
    expect(ro.help).toContain("/limba");
    expect(ru.help).toContain("/limba");
  });

  it("knows each button in either language", () => {
    expect(menuAction("Caută acum")).toBe("search");
    expect(menuAction("Искать сейчас")).toBe("search"); // the old label, still on some keyboards
    expect(menuAction("Найти выгодные")).toBe("search");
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
    expect(await touchUser(pool, { chat_id: 1, language_code: "uk", source: "fb" })).toMatchObject({ lang: "ru", isNew: true, langChosen: false, roStreak: 0 });
    await pool.query("UPDATE tg_user SET active = false WHERE chat_id = 1");
    expect(await touchUser(pool, { chat_id: 1, language_code: "ro", source: "ig" })).toMatchObject({ lang: "ru", isNew: false });
    expect(await one("SELECT source, lang, active, last_seen_at IS NOT NULL AS seen FROM tg_user")).toEqual({
      source: "fb", lang: "ru", active: true, seen: true,
    });
  });

  it("gives Romanian to v1 users who never chose a language", async () => {
    await pool.query("INSERT INTO tg_user (chat_id) VALUES (5)");
    expect(await touchUser(pool, { chat_id: 5, language_code: "ru" })).toMatchObject({ lang: "ru", isNew: false });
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
      checks7: 2, checksInDb: 1, checksWarned: 1, watches: 0,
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

  const botWith = (from: { id: number; language_code?: string }) => botHarness(pool, from);

  const menuRows = (payload: any) => payload.reply_markup.keyboard.map((r: any[]) => r.map((b) => b.text ?? b));

  it("starts in the person's language, saves the deep-link source, and switches language", async () => {
    const b = await botWith({ id: 42, language_code: "ru" });
    await b.say("/start fb_ads");
    // The greeting comes with the menu right away; the language picker is a second, short message.
    const [greeting, picker] = b.sent().map((c) => c.payload);
    expect(greeting.text).toBe(
      `${fmt(ru.start.greeting, { example: ru.start.example })}\n\nМы в Facebook: https://www.facebook.com/profile.php?id=61597597971491`,
    );
    expect(menuRows(greeting)).toEqual([["Проверить цену", "Найти выгодные"], ["Мой бюджет", "Отслеживаемые"]]);
    expect(picker.text).toBe(ru.start.pickLang);
    expect(picker.reply_markup.inline_keyboard[0].map((x: any) => [x.text, x.callback_data])).toEqual([
      ["Română", "l:ro"], ["Русский ✓", "l:ru"],
    ]);
    expect(await one("SELECT source, lang FROM tg_user WHERE chat_id = 42")).toEqual({ source: "fb_ads", lang: "ru" });

    b.calls.length = 0;
    await b.press("l:ro");
    expect(b.sent()[0]!.method).toBe("editMessageText");
    expect(b.sent()[0]!.payload.text).toBe(ro.start.pickLang);
    expect(b.sent()[0]!.payload.reply_markup.inline_keyboard[0][0].text).toBe("Română ✓");
    expect(b.last().text).toBe(ro.start.langPicked);
    expect(menuRows(b.last())).toEqual([["Verifică un preț", "Caută acum"], ["Bugetul meu", "Urmărite"]]);
    expect((await one("SELECT lang FROM tg_user WHERE chat_id = 42")).lang).toBe("ro");

    // /limba shows only the picker.
    b.calls.length = 0;
    await b.say("/limba");
    expect(b.sent().map((c) => c.payload.text)).toEqual([ro.start.pickLang]);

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
    expect(b.last().text).toBe(ro.search.pickService);
    await b.say("Limba: RU");
    expect(b.last().text).toBe(ru.start.langPicked);
    expect(menuRows(b.last())[1]).toEqual(["Мой бюджет", "Отслеживаемые"]);
    await b.say("/cauta");
    expect(b.last().text).toBe(ru.search.pickService);
    await b.say("/buget");
    expect(b.last().text).toBe(ru.budget.pickService);
    await b.say("ceva oarecare");
    expect(b.last().text).toBe(ru.menu.hint);
  });

  it("answers v1 buttons as no longer active, in the person's language", async () => {
    const b = await botWith({ id: 42, language_code: "ru" });
    for (const old of ["w:s:bo", "d:12", "x", "c:k:x:0:0:0:0", "c:k:r:999:0:0:0"]) {
      await b.press(old);
      const answer = b.calls.filter((c) => c.method === "answerCallbackQuery").at(-1)!;
      expect(answer.payload.text, old).toBe(ru.oldButton);
    }
  });

  it("speaks Romanian to v1 users without a language", async () => {
    await pool.query("INSERT INTO tg_user (chat_id) VALUES (42)");
    const b = await botWith({ id: 42 }); // no language_code from Telegram
    await b.say("Bugetul meu");
    expect(b.last().text).toBe(ro.budget.pickService);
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

  it("/raspuns: a ready comment for a group request, for the owner only", async () => {
    await pool.query("TRUNCATE listing, price_history, fb_reply_query RESTART IDENTITY CASCADE");
    const rent = (price: number) => seed(pool, { price, m2: 50, offer: "De închiriat lunar", rooms: 2, lat: 46.98, lon: 28.87 });
    for (let i = 0; i < 6; i++) await rent(700);
    const cheap = await rent(450);
    await pool.query("SELECT refresh_listing_card()");
    process.env.TELEGRAM_ADMIN_CHAT_ID = "42";
    const verifyAd = async () => ({ active: true, price: 0, sameAsDb: true, isRoom: false });
    const owner = await botHarness(pool, { id: 42 }, { verifyAd });
    await owner.say("/raspuns Caut 2 camere Botanica până la 500 euro");
    expect(owner.last().text).toMatch(/^Bună ziua/);
    expect(owner.last().text).toContain(`/anunt/${cheap}?src=fb-reply-`);
    expect(owner.last().text).toMatch(/-tel\b/);
    expect(owner.last().link_preview_options).toEqual({ is_disabled: true });
    expect((await pool.query("SELECT variant, results FROM fb_reply_query")).rows).toEqual([{ variant: "tel", results: 1 }]);
    await owner.say("/raspuns Centru 3 camere 200");
    expect(owner.last().text).toBe("Nimic verificat pentru cererea asta acum.");
    await owner.say("/raspuns");
    expect(owner.last().text).toMatch(/^Scrie cererea/);
    const other = await botHarness(pool, { id: 7 }, { verifyAd });
    await other.say("/raspuns Botanica 2 camere 500");
    expect(other.last().text).toBe(ro.menu.hint);
  });
});
