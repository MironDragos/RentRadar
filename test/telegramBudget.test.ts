// Bot v2, phase 8: "Bugetul meu".
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";
import { botHarness } from "./helpers/telegram.js";
import {
  budgetMax, budgetPrices, budgetResult, budgetRooms, budgetSectors, budgetSummary, decodeBudget, encodeBudget,
  parseAmount, sectorLine, sectorSearch, trendWord, type Sector,
} from "../src/telegram/budget.js";
import { STUDIO, ZONES } from "../src/telegram/search.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";
import { fmt } from "../src/telegram/i18n/index.js";

describe("budget state", () => {
  it("decodes every step and refuses garbage", () => {
    expect(decodeBudget("b:s")).toEqual({ step: "s" });
    expect(decodeBudget("b:r:s")).toEqual({ step: "r", svc: "s" });
    expect(decodeBudget("b:p:r:2")).toEqual({ step: "p", svc: "r", rooms: 2 });
    expect(decodeBudget("b:x:r:1:4")).toEqual({ step: "x", state: { svc: "r", rooms: 1, budget: 4 } });
    expect(decodeBudget("b:z:r:1:4:4")).toEqual({ step: "z", state: { svc: "r", rooms: 1, budget: 4 }, zone: 4 });
    expect(decodeBudget(encodeBudget("x", { svc: "h", rooms: 0, budget: 4 }))).toEqual({ step: "x", state: { svc: "h", rooms: 0, budget: 4 } });
    for (const bad of ["b:x:r:1:0", "b:x:r:1:7", "b:z:r:1:4:7", "b:x:q:1:2", "b:r:x", "b:x:r:1:4:3", "b"]) {
      expect(decodeBudget(bad), bad).toBeNull();
    }
  });

  it("carries a typed amount and 'any rooms' in the button data", () => {
    const st = { svc: "r" as const, rooms: 0, budget: 0, amount: 450 };
    expect(encodeBudget("x", st)).toBe("b:x:r:0:a450");
    expect(decodeBudget("b:x:r:0:a450")).toEqual({ step: "x", state: st });
    expect(decodeBudget(`b:z:s:2:a1250000:${ZONES.length - 1}`)).toEqual({
      step: "z", state: { svc: "s", rooms: 2, budget: 0, amount: 1250000 }, zone: ZONES.length - 1,
    });
    expect(`b:z:s:4:a99999999:6`.length).toBeLessThanOrEqual(64);
    expect(decodeBudget("b:x:r:0:a")).toBeNull();
    expect(budgetMax(st)).toBe(450);
    expect(sectorSearch(st, 1)).toEqual({ svc: "r", zones: 2, rooms: 0, price: 0, amount: 450, page: 0 });
    expect(budgetSummary(st, ro, "ro")).toBe("Chirie lunară · oricâte camere · până la 450 €/lună");
    // A bigger budget from a typed amount: the next bucket above it.
    const none = budgetResult(st, [], ro, "ro").kb.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(none[0]).toBe("b:x:r:0:5"); // 500 €
    expect(parseAmount("450")).toBe(450);
    expect(parseAmount("75 000 €")).toBe(75000);
    expect(parseAmount("75k")).toBe(75000);
    expect(parseAmount("75 mii")).toBe(75000);
    expect(parseAmount("80 тыс")).toBe(80000);
    expect(parseAmount("1.250.000")).toBe(1250000);
    for (const bad of ["salut", "2 camere", "", "450 camere"]) expect(parseAmount(bad), bad).toBeNull();
  });

  it("asks for rooms with an 'any' choice, and invites a typed amount", () => {
    const kb = budgetRooms("r", ro).kb.inline_keyboard.flat().map((b: any) => [b.text, b.callback_data]);
    expect(kb).toContainEqual(["Oricâte", "b:p:r:0"]);
    expect(budgetPrices("r", 0, ro).text).toBe("Care e bugetul? Alege mai jos sau scrie suma, de exemplu 350.");
    expect(budgetPrices("d", 0, ro).text).toContain("de exemplu 40.");
    expect(budgetPrices("s", 2, ru).text).toBe("Какой бюджет? Выбери ниже или напиши сумму, например 65000.");
    expect(budgetPrices("r", 0, ro).kb.inline_keyboard.map((row) => row.length)).toEqual([2, 2, 2, 1]);
  });

  it("opens the sector in search with the same service, rooms and price bucket", () => {
    expect(sectorSearch({ svc: "r", rooms: 1, budget: 4 }, ZONES.indexOf("Ciocana"))).toEqual({
      svc: "r", zones: 1 << ZONES.indexOf("Ciocana"), rooms: 1, price: 4, page: 0,
    });
  });

  it("calls ±2% stable, beyond that up or down", () => {
    expect(trendWord(2, ro)).toBe("prețuri stabile");
    expect(trendWord(-2, ro)).toBe("prețuri stabile");
    expect(trendWord(2.1, ro)).toBe("+2%, se scumpește");
    expect(trendWord(-3.4, ro)).toBe("−3%, se ieftinește");
    expect(trendWord(5, ru)).toBe("+5%, дорожает");
    expect(trendWord(null, ro)).toBeNull();
  });

  it("writes one line per sector", () => {
    const x: Sector = { zone: "Ciocana", zoneIndex: 4, offers: 14, m2: 41, trend: 0.5 };
    expect(sectorLine(x, ro, "ro")).toBe("<b>Ciocana</b> — 41 m² în medie · 14 oferte · prețuri stabile");
    expect(sectorLine({ ...x, trend: null, offers: 21 }, ro, "ro")).toBe("<b>Ciocana</b> — 41 m² în medie · 21 de oferte");
  });

  it("names sectors in Cyrillic for Russian", () => {
    const x: Sector = { zone: "Ciocana", zoneIndex: 4, offers: 14, m2: 41, trend: null };
    expect(sectorLine(x, ru, "ru")).toMatch(/^<b>Чеканы<\/b>/);
    const kb = budgetResult({ svc: "r", rooms: 1, budget: 4 }, [x], ru, "ru").kb;
    expect(kb.inline_keyboard[0]![0]!.text).toBe("Чеканы");
  });

  it("never sends an empty row of buttons", () => {
    const sector = (i: number): Sector => ({ zone: ZONES[i]!, zoneIndex: i, offers: 20, m2: 40, trend: null });
    for (const n of [1, 2, 6, 7]) {
      const kb = budgetResult({ svc: "r", rooms: 1, budget: 4 }, Array.from({ length: n }, (_, i) => sector(i)), ro, "ro").kb;
      expect(kb.inline_keyboard.every((row) => row.length > 0), `${n} sectors`).toBe(true);
    }
  });

  it("offers a bigger budget when nothing qualifies, except at the top bucket", () => {
    const kb = (s: any) => s.kb.inline_keyboard.flat().map((b: any) => [b.text, b.callback_data]);
    expect(kb(budgetResult({ svc: "r", rooms: 1, budget: 4 }, [], ro, "ro"))).toEqual([
      ["Mărește bugetul", "b:x:r:1:5"], ["← Schimbă bugetul", "b:p:r:1"],
    ]);
    expect(kb(budgetResult({ svc: "h", rooms: 0, budget: 4 }, [], ro, "ro"))).toEqual([["← Schimbă bugetul", "b:p:h:0"]]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("budget with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user, tg_event, zone_daily_stats RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  const HERE = { lat: 46.98, lon: 28.87 };
  const rent = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 40, ...HERE, offer: "De închiriat lunar", rooms: 1, first_date: "2026-11-01", ...r });
  const stat = (date: string, zone: string, avg: number) =>
    pool.query(
      `INSERT INTO zone_daily_stats (date, city, zone, kind_group, offer_type, rooms_group, count, avg_price, avg_price_m2)
       VALUES ($1::date, 'Chișinău', $2, 'apartments', 'De închiriat lunar', '1', 10, $3, $3 / 40.0)`,
      [date, zone, avg],
    );
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

  it("counts offers in budget per sector, hides small sectors, sorts by good prices", async () => {
    for (let i = 0; i < 9; i++) await rent({ price: 400, zone: "Ciocana" }); // market at 400
    for (const p of [300, 320, 340]) await rent({ price: p, zone: "Ciocana" }); // 3 good, in budget
    for (let i = 0; i < 6; i++) await rent({ price: 380, zone: "Botanica", m2: 30 + i }); // 6 offers, no market
    for (let i = 0; i < 4; i++) await rent({ price: 350, zone: "Centru" }); // under SECTOR_MIN
    await rent({ price: 390, zone: "Durlești" }); // not one of the 7 sectors
    await rent({ price: 450, zone: "Ciocana" }); // over budget
    await rent({ price: 380, zone: "Ciocana", rooms: 2 }); // other rooms
    await stat(daysAgo(30), "Ciocana", 400);
    await stat(daysAgo(0), "Ciocana", 420);
    await stat(daysAgo(30), "Botanica", 380);
    await stat(daysAgo(0), "Botanica", 383);
    await pool.query("SELECT refresh_listing_card()");

    await stat(daysAgo(30), "Râșcani", 300); // a thin estimate: no trend from it
    await pool.query("UPDATE zone_daily_stats SET count = 2 WHERE zone = 'Râșcani'");
    await stat(daysAgo(0), "Râșcani", 400);
    for (let i = 0; i < 5; i++) await rent({ price: 390, zone: "Râșcani" });
    await pool.query("SELECT refresh_listing_card()");
    const s = await budgetSectors(pool, { svc: "r", rooms: 1, budget: 4 }); // up to 400 €
    expect(s.map(({ zone, offers, m2, trend }) => ({ zone, offers, m2, trend }))).toEqual([
      { zone: "Ciocana", offers: 12, m2: 40, trend: 5 },
      { zone: "Botanica", offers: 6, m2: 33, trend: 0.8 },
      { zone: "Râșcani", offers: 5, m2: 40, trend: null },
    ]);
  });

  it("takes any number of rooms and a typed amount", async () => {
    for (let i = 0; i < 6; i++) await rent({ price: 400, zone: "Ciocana", rooms: 1 + (i % 3), m2: 30 + i * 10 });
    for (const p of [300, 320]) await rent({ price: p, zone: "Ciocana", rooms: 1 });
    await rent({ price: 460, zone: "Ciocana", rooms: 2 }); // over 450
    await pool.query("SELECT refresh_listing_card()");
    const b = await botHarness(pool, { id: 42 });
    await b.press("b:p:r:0");
    expect(b.last().text).toBe(fmt(ro.budget.pickBudgetTyped, { ex: "350" }));
    await b.say("450");
    expect(b.sent().at(-1)!.method).toBe("sendMessage");
    expect(b.last().text).toContain("<b>Chirie lunară · oricâte camere · până la 450 €/lună</b>");
    expect(b.last().text).toContain("<b>Ciocana</b>");
    expect(b.last().text).toContain("8 oferte");
    const zone = b.last().reply_markup.inline_keyboard[0][0].callback_data;
    expect(zone).toBe(`b:z:r:0:a450:${ZONES.indexOf("Ciocana")}`);
    await b.press(zone);
    expect(b.last().text).toContain("<b>Chirie lunară · Ciocana · oricâte camere · până la 450 €/lună</b>");
    // Without a budget question just before, a number is a search, not a budget.
    await pool.query("UPDATE tg_event SET created_at = now() - interval '2 hours' WHERE kind = 'budget_ask'");
    await b.say("450");
    expect(b.last().text).not.toContain("până la 450 €/lună</b>\nUnde");
  });

  it("counts studios and whole flats apart, without rooms in shared flats", async () => {
    for (let i = 0; i < 6; i++) await rent({ price: 300, zone: "Ciocana", rooms: 0 });
    for (let i = 0; i < 5; i++) await rent({ price: 300, zone: "Ciocana", rooms: 1 });
    for (let i = 0; i < 7; i++) await rent({ price: 300, zone: "Ciocana", rooms: 1, kind: "room" });
    await pool.query("SELECT refresh_listing_card()");
    const offers = async (rooms: number) =>
      (await budgetSectors(pool, { svc: "r", rooms, budget: 4 })).find((x) => x.zone === "Ciocana")?.offers;
    expect(await offers(STUDIO)).toBe(6);
    expect(await offers(1)).toBe(5);
    expect(await offers(0)).toBe(18);
    expect(budgetRooms("r", ro).kb.inline_keyboard[0]).toEqual([{ text: "Garsonieră", callback_data: `b:p:r:${STUDIO}` }]);
    expect(decodeBudget(`b:x:r:${STUDIO}:4`)).toEqual({ step: "x", state: { svc: "r", rooms: STUDIO, budget: 4 } });
    expect(budgetSummary({ svc: "r", rooms: STUDIO, budget: 4 }, ro, "ro")).toBe("Chirie lunară · Garsonieră · până la 400 €/lună");
  });

  it("goes service → rooms → budget → sectors → a sector's offers", async () => {
    for (let i = 0; i < 9; i++) await rent({ price: 400, zone: "Ciocana" });
    for (const p of [300, 320]) await rent({ price: p, zone: "Ciocana" });
    await pool.query("SELECT refresh_listing_card()");
    const b = await botHarness(pool, { id: 42 });
    const kb = (p: any) => p.reply_markup.inline_keyboard.flat().map((x: any) => [x.text, x.callback_data]);

    await b.say("Bugetul meu");
    expect(kb(b.last())[0]).toEqual(["Chirie lunară", "b:r:r"]);
    expect(kb(b.last())[2]).toEqual(["Cumpărare casă", "b:p:h:0"]); // houses: no rooms step
    await b.press("b:r:r");
    expect(b.last().text).toBe(ro.search.pickRooms);
    await b.press("b:p:r:1");
    expect(kb(b.last())[3]).toEqual(["până la 400 €/lună", "b:x:r:1:4"]);
    await b.press("b:x:r:1:4");
    expect(b.last().text).toContain("<b>Chirie lunară · 1 cameră · până la 400 €/lună</b>");
    expect(b.last().text).toContain("<b>Ciocana</b> — 40 m² în medie · 11 oferte");
    expect(kb(b.last())[0]).toEqual(["Ciocana", `b:z:r:1:4:${ZONES.indexOf("Ciocana")}`]);

    await b.press(`b:z:r:1:4:${ZONES.indexOf("Ciocana")}`);
    expect(b.sent().at(-1)!.method).toBe("sendMessage");
    expect(b.last().text).toContain("<b>Chirie lunară · Ciocana · 1 cameră · până la 400 €/lună</b>");
    expect(b.last().text).toContain(ro.search.found);
    expect(b.last().text).toMatch(/1\. Ciocana.*\n2\. Ciocana/);

    const ev = await pool.query("SELECT kind, payload FROM tg_event WHERE kind LIKE 'budget%' ORDER BY id");
    expect(ev.rows).toEqual([
      { kind: "budget_ask", payload: { svc: "r", rooms: 1 } },
      { kind: "budget", payload: { svc: "r", rooms: 1, budget: 4, sectors: ["Ciocana"] } },
      { kind: "budget_open_zone", payload: { svc: "r", rooms: 1, budget: 4, zone: ZONES.indexOf("Ciocana") } },
    ]);
  });
});
