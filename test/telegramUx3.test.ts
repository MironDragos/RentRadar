// Bot UX round 3 (c): language by itself, owners, seller message in the other language,
// no dead ends, money on alternatives, small texts.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";
import { botHarness } from "./helpers/telegram.js";
import { nextLang, writtenIn } from "../src/telegram/lang.js";
import { ownerIntent, readSearch } from "../src/telegram/intent.js";
import { cardButtons, cardText, type CardRow } from "../src/telegram/card.js";
import { searchCard, fresh, ZONES, STUDIO, searchLike } from "../src/telegram/search.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";

const card = (r: Partial<CardRow>): CardRow => ({
  id: 7, offer_type: "De închiriat lunar", property_kind: "apartment", kind_group: "apartments", zone: "Botanica",
  rooms: 2, m2: 50, price: 350, price_per_m2: 7, floor: 3, total_floors: 9, land_area: null,
  link: "https://999.md/ro/12345678", images: null, active: true, verdict: "fair", sim_median: 360, sim_diff_pct: -3,
  sim_n: 12, sim_scope: "zone", days: 20, repost_count: 0, drops: 0, drop_total: 0, junk: false, was_copy: false,
  reused_photos: false, ...r,
});

describe("language from what people write", () => {
  it("reads Cyrillic from 5 letters, and Romanian from diacritics or Romanian words", () => {
    expect(writtenIn("Сдаю квартиру")).toBe("ru");
    expect(writtenIn("да")).toBeNull(); // too short
    expect(writtenIn("caut garsonieră")).toBe("ro");
    expect(writtenIn("vreau 2 camere la Botanica")).toBe("ro");
    expect(writtenIn("Botanica 400")).toBeNull(); // a place and a number: no language
    expect(writtenIn("ok thanks")).toBeNull();
  });

  it("switches to Russian at once, back to Romanian after 2 messages in a row, never after a choice", () => {
    expect(nextLang({ lang: "ro", chosen: false, roStreak: 0 }, "двушка на Ботанике")).toEqual({ switchTo: "ru", roStreak: 0 });
    expect(nextLang({ lang: "ru", chosen: false, roStreak: 0 }, "caut garsonieră")).toEqual({ switchTo: null, roStreak: 1 });
    expect(nextLang({ lang: "ru", chosen: false, roStreak: 1 }, "Botanica 400")).toEqual({ switchTo: null, roStreak: 0 });
    expect(nextLang({ lang: "ru", chosen: false, roStreak: 1 }, "vreau 2 camere")).toEqual({ switchTo: "ro", roStreak: 0 });
    expect(nextLang({ lang: "ro", chosen: true, roStreak: 0 }, "двушка на Ботанике")).toEqual({ switchTo: null, roStreak: 0 });
    expect(nextLang({ lang: "ru", chosen: true, roStreak: 1 }, "vreau 2 camere")).toEqual({ switchTo: null, roStreak: 0 });
  });
});

describe("owners and typed searches", () => {
  it("knows an owner from a searcher", () => {
    for (const t of ["Dau în chirie apartamentul", "vreau să vând", "cât să cer pe el?", "apartamentul meu e pe Botanica",
      "сдаю квартиру", "хочу сдать", "продаю двушку", "как продать", "сколько просить?", "моя квартира"]) {
      expect(ownerIntent(t), t).toBe(true);
    }
    for (const t of ["caut 2 camere Botanica", "снять квартиру", "cumpăr garsonieră", "куплю однушку"]) {
      expect(ownerIntent(t), t).toBe(false);
    }
  });

  it("calls a search full when it says the kind of offer and one filter", () => {
    expect(readSearch("2 camere Botanica 400")?.full).toBe(true); // the price tells rent from sale
    expect(readSearch("chirie Botanica")?.full).toBe(true);
    expect(readSearch("garsonieră Botanica")?.full).toBe(false); // which offer? the card asks
    expect(readSearch("chirie")?.full).toBe(false); // no filter
  });
});

describe("texts", () => {
  it("names the other kind of offer, and shares in Russian", () => {
    expect(searchCard(fresh("r"), ro, "ro").kb.inline_keyboard.at(-1)![0]!.text).toBe("Alt tip de anunț");
    expect(searchCard(fresh("r"), ru, "ru").kb.inline_keyboard.at(-1)![0]!.text).toBe("Другой тип");
    expect(cardButtons(card({}), ru, "ru").inline_keyboard[0]![0]!.text).toBe("Поделиться");
    expect(ru.menu.search).toBe("Найти выгодные");
    expect(ro.card.wasCopy).toBe("Apartamentul a mai fost postat. Îți arăt primul anunț.");
    expect(ru.card.wasCopy).toBe("Эту квартиру уже выкладывали. Показываю первое объявление.");
  });

  it("shows how much cheaper each alternative is, in money, and ⚠ on one far under similar ones", () => {
    const base = card({ price: 350 });
    const alts = [card({ id: 8, price: 300, sim_diff_pct: -12 }), card({ id: 9, price: 220, sim_diff_pct: -35 })];
    const t = cardText(base, alts, ro, "ro");
    expect(t).toContain("– 300 €/lună (cu 50 € mai ieftin)");
    expect(t).toMatch(/\n⚠ 2\. <a [^>]+>Apartament cu 2 camere, Botanica, 50 m²<\/a> – 220 €\/lună \(cu 130 € mai ieftin\)/);
    expect(cardText(base, alts, ru, "ru")).toContain("(на 50 € дешевле)");
    const sale = card({ offer_type: "Vând", price: 65000, price_per_m2: 1300 });
    const saleAlt = card({ id: 8, offer_type: "Vând", price: 70000, m2: 60, price_per_m2: 1180, sim_diff_pct: -10 });
    expect(cardText(sale, [saleAlt], ro, "ro")).toContain("70 000 € · 1 180 €/m² (cu 120 €/m² mai ieftin)");
  });

  it("searches like an ad: its service, sector and rooms", () => {
    expect(searchLike(card({ rooms: 0 }))).toEqual({ svc: "r", zones: 1 << ZONES.indexOf("Botanica"), rooms: STUDIO, price: 0, page: 0 });
    expect(searchLike(card({ offer_type: "Vând", kind_group: "houses", property_kind: "house", zone: "Durlești" })))
      .toEqual({ svc: "h", zones: 0, rooms: 0, price: 0, page: 0 });
    expect(searchLike(card({ offer_type: "Vând", rooms: 5 })).rooms).toBe(4);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("round 3 with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user, tg_event RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  const HERE = { lat: 46.98, lon: 28.87 };
  let ext = 20_000_000;
  const ad = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, ...HERE, id_extern: String(ext++), first_date: "2026-11-01", ...r });
  const refresh = () => pool.query("SELECT refresh_listing_card()");
  const extOf = async (id: number) => (await pool.query("SELECT id_extern FROM listing WHERE id = $1", [id])).rows[0].id_extern;
  const user = async (id: number) => (await pool.query("SELECT lang, lang_chosen, ro_streak FROM tg_user WHERE chat_id = $1", [id])).rows[0];

  it("switches to Russian for a Russian message, says so once, and answers in Russian", async () => {
    const b = await botHarness(pool, { id: 42, language_code: "ro" });
    await b.say("/start");
    b.calls.length = 0;
    await b.say("сдаю квартиру на Ботанике");
    expect(b.sent().map((c) => c.payload.text)).toEqual([ru.start.autoSwitched, ru.owner]);
    expect(b.sent()[0]!.payload.reply_markup.keyboard[0].map((x: any) => x.text)).toEqual(["Проверить цену", "Найти выгодные"]);
    expect(await user(42)).toEqual({ lang: "ru", lang_chosen: false, ro_streak: 0 });
    b.calls.length = 0;
    await b.say("Мой бюджет");
    expect(b.sent().map((c) => c.payload.text)).toEqual([ru.budget.pickService]); // no second note
    const ev = await pool.query("SELECT kind, payload FROM tg_event WHERE kind IN ('lang', 'owner_intent', 'text_search') ORDER BY id");
    expect(ev.rows).toEqual([{ kind: "lang", payload: { lang: "ru", auto: true } }, { kind: "owner_intent", payload: {} }]);
  });

  it("goes back to Romanian only after 2 Romanian messages in a row, and never after a choice", async () => {
    const b = await botHarness(pool, { id: 42, language_code: "ru" });
    await b.say("caut ceva ieftin");
    expect(await user(42)).toMatchObject({ lang: "ru", ro_streak: 1 });
    await b.say("Botanica");
    expect(await user(42)).toMatchObject({ lang: "ru", ro_streak: 0 });
    await b.say("caut ceva ieftin");
    b.calls.length = 0;
    await b.say("vreau o garsonieră");
    expect(b.sent()[0]!.payload.text).toBe(ro.start.autoSwitched);
    expect(await user(42)).toMatchObject({ lang: "ro", lang_chosen: false });

    await b.press("l:ro"); // a choice
    expect(await user(42)).toMatchObject({ lang: "ro", lang_chosen: true });
    b.calls.length = 0;
    await b.say("двушка на Ботанике");
    expect(b.sent().map((c) => c.payload.text)).not.toContain(ru.start.autoSwitched);
    expect(await user(42)).toMatchObject({ lang: "ro" });
  });

  it("answers owners with a fixed text, no search", async () => {
    const b = await botHarness(pool, { id: 42 });
    await b.say("Vreau să vând apartamentul, cât să cer?");
    expect(b.last().text).toBe(
      "Pentru proprietari încă lucrez la o funcție separată. Până atunci: trimite-mi link-ul anunțului tău " +
      "și îți arăt cum stă prețul față de apartamente asemănătoare.",
    );
    const ev = await pool.query("SELECT kind FROM tg_event ORDER BY id");
    expect(ev.rows.map((r) => r.kind)).toEqual(["owner_intent"]);
    expect(ru.owner).toBe(
      "Для владельцев отдельная функция ещё в работе. Пока можешь прислать ссылку на своё объявление, " +
      "и я покажу, как цена выглядит на фоне похожих квартир.",
    );
  });

  it("gives the seller message in the other language", async () => {
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500 });
    const id = await ad({ offer: "De închiriat lunar", price: 600 });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.press(`n:${id}`);
    expect(b.last().reply_markup.inline_keyboard).toEqual([[{ text: "Același mesaj în rusă", callback_data: `m:${id}` }]]);
    await b.press(`m:${id}`);
    expect(b.last().text).toMatch(/^<code>Здравствуйте! Меня интересует квартира: https:\/\/999\.md\/ro\/\d+\./);
    const r = await botHarness(pool, { id: 43, language_code: "ru" });
    await r.press(`n:${id}`);
    expect(r.last().reply_markup.inline_keyboard[0][0].text).toBe("То же сообщение на румынском");
    await r.press(`m:${id}`);
    expect(r.last().text).toMatch(/^<code>Bună ziua! Mă interesează apartamentul/);
  });

  it("leaves no dead end when an ad is gone", async () => {
    // Not in our database and gone: a new search.
    const gone = async () => { throw new Error("HTTP_404"); };
    const b = await botHarness(pool, { id: 42 }, { scrape: gone });
    await b.say("https://999.md/ro/99999999");
    expect(b.last().text).toBe(ro.check.gone);
    expect(b.last().reply_markup.inline_keyboard).toEqual([[{ text: "Caută acum", callback_data: "s" }]]);
    await b.press("s");
    expect(b.last().text).toBe(ro.search.pickService);

    // In our database but no longer published: similar offers, or a new search.
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500, zone: "Ciocana", rooms: 0 });
    const deal = await ad({ offer: "De închiriat lunar", price: 380, zone: "Ciocana", rooms: 0 });
    const old = await ad({ offer: "De închiriat lunar", price: 450, zone: "Ciocana", rooms: 0, active: false });
    await refresh();
    await b.say(`https://999.md/ro/${await extOf(old)}`);
    expect(b.last().reply_markup.inline_keyboard[0]).toEqual([
      { text: "Asemănătoare", callback_data: `a:${old}` }, { text: "Caută acum", callback_data: "s" },
    ]);
    await b.press(`a:${old}`);
    expect(b.sent().at(-1)!.method).toBe("sendMessage");
    expect(b.last().text).toMatch(/^<b>Chirie lunară · Ciocana · garsonieră · orice preț<\/b>/);
    expect(b.last().reply_markup.inline_keyboard[0]).toContainEqual({ text: "1", callback_data: `o:${deal}` });
  });

  it("gives a budget example for the service", async () => {
    const b = await botHarness(pool, { id: 42 });
    await b.press("b:p:d:2");
    expect(b.last().text).toBe("Care e bugetul? Alege mai jos sau scrie suma, de exemplu 40.");
    await b.say("1");
    expect(b.last().text).toBe("Scrie suma în euro, de exemplu 40.");
  });
});
