// Bot v2, phase 5: "Caută acum".
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";
import { botHarness } from "./helpers/telegram.js";
import {
  PRICE_BUCKETS, STUDIO, ZONES, buildScreen, dealLine, priceScreen, roomsScreen, searchCard, zonesScreen, decodeSearch, encodeSearch, findDeals, fresh, siteSearchUrl, summary, toggleZone, withSeed,
  type SearchState, type View,
} from "../src/telegram/search.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";
import { zoneName } from "../src/telegram/i18n/index.js";
import { findCardById, headline } from "../src/telegram/card.js";

describe("search state in button data", () => {
  it("carries a typed range or minimum in the button data, and says it in the summary", () => {
    for (const st of [{ amount: 400, min: 300 }, { min: 300 }, { amount: 20000, min: 15000 }]) {
      const s = { ...fresh("r"), ...st, price: 0 };
      const data = encodeSearch("l", s);
      expect(data.length).toBeLessThanOrEqual(64);
      expect(decodeSearch(data)).toEqual({ view: "l", state: s });
    }
    expect(summary({ ...fresh("r"), amount: 400, min: 300 }, ro, "ro")).toContain("300–400 €/lună");
    expect(summary({ ...fresh("r"), min: 300 }, ro, "ro")).toContain("de la 300 €/lună");
    expect(summary({ ...fresh("r"), min: 300 }, ru, "ru")).toContain("от 300");
    expect(siteSearchUrl({ ...fresh("r"), amount: 400, min: 300 })).toContain("pret_min=300&pret_max=400");
  });

  it("carries the shuffle in the button data; a page without one keeps the old order", () => {
    const s: SearchState = { svc: "s", zones: 127, rooms: 4, price: 0, amount: 99999999, min: 99999999, page: 9999, build: "n", seed: 9999 };
    const data = encodeSearch("l", s);
    expect(data.length).toBeLessThanOrEqual(64);
    expect(decodeSearch(data)).toEqual({ view: "l", state: s });
    expect(withSeed(fresh("r")).seed).toBeGreaterThan(0);
    expect(withSeed({ ...fresh("r"), seed: 7 }).seed).toBe(7);
    expect(withSeed({ ...fresh("r"), page: 1 }).seed).toBeUndefined();
    expect(decodeSearch("c:l:r:0:0:0:0:x0")).toBeNull();
  });

  it("survives a round trip for every view, within Telegram's 64 bytes", () => {
    const s: SearchState = { svc: "s", zones: 127, rooms: 4, price: 4, page: 999 };
    for (const view of ["k", "z", "r", "p", "l"] as View[]) {
      const data = encodeSearch(view, s);
      expect(decodeSearch(data)).toEqual({ view, state: s });
      expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
    }
  });

  it("refuses garbage and drops rooms for houses", () => {
    for (const bad of ["c:k:x:0:0:0:0", "c:k:r:128:0:0:0", "c:q:r:0:0:0:0", "c:k:r:0:6:0:0", "c:s", "x"]) {
      expect(decodeSearch(bad), bad).toBeNull();
    }
    expect(decodeSearch("c:k:h:0:3:1:0")!.state.rooms).toBe(0);
  });

  it("carries the building at the end, keeps old buttons working, and never sets it for houses", () => {
    const s: SearchState = { svc: "s", zones: 127, rooms: 5, price: 0, amount: 99999999, min: 99999999, page: 999, build: "n" };
    for (const view of ["k", "z", "r", "p", "b", "l"] as View[]) {
      const data = encodeSearch(view, s);
      expect(decodeSearch(data)).toEqual({ view, state: s });
      expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
    }
    expect(encodeSearch("l", fresh("r"))).toBe("c:l:r:0:0:0:0");
    expect(decodeSearch("c:l:h:0:0:0:0:n")!.state.build).toBeUndefined();
    expect(decodeSearch("c:l:r:0:0:0:0:x")).toBeNull();
    expect(summary({ ...fresh("r"), rooms: 2, build: "n" }, ro, "ro")).toBe("Chirie lunară · tot Chișinăul · 2 camere · bloc nou · orice preț");
    expect(summary({ ...fresh("r"), build: "o" }, ru, "ru")).toContain("старый фонд");
    expect(siteSearchUrl({ ...fresh("r"), build: "n" })).toContain("proprietate=apartament&fond=nou");
    expect(siteSearchUrl({ ...fresh("s"), build: "o" })).toContain("proprietate=apartament&sub_pret=1&sort=valoare&fond=secundar");
    const texts = (svc: "r" | "h") => searchCard(fresh(svc), ro, "ro").kb.inline_keyboard.map((r) => r.map((b) => b.text));
    expect(texts("r").slice(0, 2)).toEqual([["Zone", "Camere"], ["Preț", "Bloc"]]);
    expect(texts("h")[0]).toEqual(["Zone", "Preț"]);
    expect(buildScreen({ ...fresh("r"), build: "n" }, ro).kb.inline_keyboard.flat()).toEqual([
      { text: "✓ Bloc nou", callback_data: "c:k:r:0:0:0:0:n" }, { text: "Bloc vechi", callback_data: "c:k:r:0:0:0:0:o" },
      { text: "Orice bloc", callback_data: "c:k:r:0:0:0:0" },
    ]);
  });

  it("toggles zones in a bitmask; 0 is the whole city", () => {
    let m = toggleZone(0, ZONES.indexOf("Botanica"));
    m = toggleZone(m, ZONES.indexOf("Centru"));
    expect(m).toBe(3);
    expect(toggleZone(m, 0)).toBe(2);
    expect(summary({ ...fresh("r"), zones: 3, rooms: 2, price: 4 }, ro, "ro")).toBe("Chirie lunară · Centru, Botanica · 2 camere · până la 400 €/lună");
    expect(summary(fresh("h"), ro, "ro")).toBe("Cumpărare casă · tot Chișinăul · orice preț");
    expect(summary({ ...fresh("d"), rooms: 4 }, ru, "ru")).toBe("Аренда посуточно · весь Кишинёв · 4+ комнат · любая цена");
  });

  it("uses the spec's price buckets", () => {
    expect(PRICE_BUCKETS).toEqual({
      r: [200, 250, 300, 400, 500, 700], s: [50000, 75000, 100000, 150000], h: [75000, 100000, 150000, 250000], d: [25, 35, 50, 75],
    });
  });

  it("links to the same search on the site", () => {
    expect(siteSearchUrl({ svc: "s", zones: 0b1000010, rooms: 2, price: 3, page: 0 })).toBe(
      "https://vreauchirie.md/cauta?tip=vanzare&proprietate=apartament&sub_pret=1&sort=valoare&zona=botanica,posta-veche&camere=2&pret_max=100000",
    );
  });
});

describe("an exact price in the search", () => {
  it("travels in the button data and shows in the summary", () => {
    const st = { ...fresh("r"), amount: 450 };
    expect(encodeSearch("l", st)).toBe("c:l:r:0:0:a450:0");
    expect(decodeSearch("c:l:r:0:0:a450:0")).toEqual({ view: "l", state: st });
    expect(summary(st, ro, "ro")).toBe("Chirie lunară · tot Chișinăul · oricâte camere · până la 450 €/lună");
    expect(siteSearchUrl(st)).toContain("pret_max=450");
    // Picking a bucket or "any price" drops the typed amount.
    const kb = priceScreen(st, ro).kb.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(kb[0]).toBe("c:k:r:0:0:1:0"); // 200 €
    expect(kb.slice(0, 6)).toEqual([1, 2, 3, 4, 5, 6].map((i) => `c:k:r:0:0:${i}:0`));
    expect(priceScreen(st, ro).kb.inline_keyboard.map((row) => row.length)).toEqual([2, 2, 2, 1]);
    expect(kb.at(-1)).toBe("c:k:r:0:0:0:0");
    expect(encodeSearch("l", { svc: "s", zones: 127, rooms: 4, price: 0, amount: 99999999, page: 999 }).length).toBeLessThanOrEqual(64);
  });
});

describe("zone names", () => {
  it("are in Cyrillic for Russian everywhere a zone is shown, and unchanged in Romanian", () => {
    expect(zoneName("Botanica", ru)).toBe("Ботаника");
    expect(zoneName("Poșta Veche", ru)).toBe("Старая Почта");
    expect(zoneName("Undeva Nou", ru)).toBe("Undeva Nou"); // unknown: as it is
    expect(zoneName("Botanica", ro)).toBe("Botanica");
    expect(zoneName(null, ru)).toBeNull();
    const st = { ...fresh("r"), zones: 0b11 };
    expect(summary(st, ru, "ru")).toContain("Центр, Ботаника");
    expect(zonesScreen(st, ru).kb.inline_keyboard[0]!.map((b) => b.text)).toEqual(["✓ Центр", "✓ Ботаника"]);
  });
});

describe("result lines", () => {
  const deal = (r: Record<string, unknown>) => ({
    id: 1, offer_type: "De închiriat lunar", property_kind: "apartment", kind_group: "apartments", zone: "Botanica",
    rooms: 3, m2: 80, price: 700, price_per_m2: 8.75, floor: 4, total_floors: 9, land_area: null, link: "x", images: null,
    active: true, verdict: "under", sim_median: 1000, sim_diff_pct: -30, sim_n: 20, sim_scope: "zone", days: 10,
    repost_count: 0, drops: 0, drop_total: 0, junk: false, was_copy: false, reused_photos: false, flagged: false, ...r,
  }) as any;

  it("tells apart flats that differ only in floor", () => {
    expect(dealLine(1, deal({}), ro, "ro")).toBe("1. Botanica, 3 camere, 80 m², et. 4/9 – 700 €/lună (−30%)");
    expect(dealLine(2, deal({ floor: 7, total_floors: null }), ro, "ro")).toBe("2. Botanica, 3 camere, 80 m², et. 7 – 700 €/lună (−30%)");
    expect(dealLine(1, deal({}), ru, "ru")).toBe("1. Ботаника, 3 комнаты, 80 м², эт. 4/9 – 700 €/мес. (−30%)");
    expect(dealLine(1, deal({ floor: null }), ro, "ro")).toBe("1. Botanica, 3 camere, 80 m² – 700 €/lună (−30%)");
    const house = deal({ offer_type: "Vând", property_kind: "house", kind_group: "houses", rooms: null, floor: null, total_floors: null,
      m2: 142, price: 180000, price_per_m2: 1268, land_area: 6 });
    expect(dealLine(1, house, ro, "ro")).toBe("1. Botanica, casă, 142 m² – 180 000 € · 1 268 €/m² (−30%)");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("search with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user, tg_event RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  const HERE = { lat: 46.98, lon: 28.87 };
  const rent = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, ...HERE, offer: "De închiriat lunar", first_date: "2026-11-01", ...r });
  /** 9 rents at 500 €/month in a zone, so a cheaper one gets "under". */
  const market = async (zone = "Botanica", rooms = 2) => {
    for (let i = 0; i < 9; i++) await rent({ price: 500, zone, rooms });
  };
  const refresh = () => pool.query("SELECT refresh_listing_card()");

  it("finds offers at least 20% under similar ones, one per apartment: down to −30% first, deeper ones after", async () => {
    await market();
    await market("Centru");
    const a = await rent({ price: 400 }); // −20%
    const b = await rent({ price: 300 }); // −40%
    await rent({ price: 300, floor: (await pool.query("SELECT floor FROM listing WHERE id=$1", [b])).rows[0].floor }); // copy of b
    const c = await rent({ price: 390, zone: "Centru" }); // −22%
    await rent({ price: 420, zone: "Centru" }); // −16%: a good verdict on the card, but under 20%
    await rent({ price: 480 }); // fair
    await rent({ price: 150 }); // −70%: suspicious, no verdict
    await refresh();
    const all = await findDeals(pool, fresh("r"));
    expect(all.rows.map((r) => r.id)).toEqual([c, a, b]);
    expect(all.total).toBe(3);
    const bot = await findDeals(pool, { ...fresh("r"), zones: 1 << ZONES.indexOf("Botanica") });
    expect(bot.rows.map((r) => r.id)).toEqual([a, b]);
    expect((await findDeals(pool, { ...fresh("r"), price: 3 })).rows.map((r) => r.id)).toEqual([b]); // ≤ 300
    expect((await findDeals(pool, { ...fresh("r"), rooms: 3 })).total).toBe(0);
    expect((await findDeals(pool, fresh("s"))).total).toBe(0);
  });

  it("finds studios with «O cameră» ads, and leaves those out of the 1–4 rooms filters", async () => {
    await market("Botanica", 0); // 9 studios at 500
    await market("Botanica", 1); // 9 one-room flats at 500
    const studio = await rent({ price: 380, rooms: 0 }); // −24%
    const oneRoom = await rent({ price: 380, rooms: 1 });
    for (let i = 0; i < 9; i++) await rent({ price: 500, rooms: 1, kind: "room" });
    const shared = await rent({ price: 380, rooms: 1, kind: "room" });
    await refresh();
    expect((await findDeals(pool, { ...fresh("r"), rooms: STUDIO })).rows.map((r) => r.id)).toEqual([studio, shared].sort((a, b) => a - b));
    expect((await findDeals(pool, { ...fresh("r"), rooms: 1 })).rows.map((r) => r.id)).toEqual([oneRoom]);
    expect((await findDeals(pool, fresh("r"))).rows.map((r) => r.id).sort()).toEqual([studio, oneRoom, shared].sort());
    const kb = roomsScreen(fresh("r"), ro).kb.inline_keyboard;
    expect(kb[0]).toEqual([{ text: "Garsonieră", callback_data: "c:k:r:0:5:0:0" }]);
    expect(kb[1]!.map((b) => b.text)).toEqual(["1", "2", "3", "4+"]);
    expect(roomsScreen(fresh("r"), ru).kb.inline_keyboard[0]![0]!.text).toBe("Гостинка");
    expect(decodeSearch("c:l:r:0:5:0:0")?.state.rooms).toBe(STUDIO);
    expect(summary({ ...fresh("r"), rooms: STUDIO }, ro, "ro")).toContain("garsonieră");
    // An «O cameră» ad is labelled a studio, in a results line and on its card.
    const row = (await findDeals(pool, { ...fresh("r"), rooms: STUDIO })).rows.find((r) => r.id === shared)!;
    expect(dealLine(1, row, ro, "ro")).toContain("Botanica, garsonieră");
    expect(dealLine(1, row, ru, "ru")).toContain("гостинка");
    expect(headline((await findCardById(pool, shared))!, ro, "ro")).toBe("Garsonieră, Botanica");
  });

  it("puts flagged listings after clean ones in the same 10-point band; past −30%, the closest first", async () => {
    await market();
    const flagged = await rent({ price: 330, first_date: new Date().toISOString().slice(0, 10) }); // −34%, new: cheap_new
    const clean = await rent({ price: 340 }); // −32%
    const deeper = await rent({ price: 280 }); // −44%, next band
    await refresh();
    const res = await findDeals(pool, fresh("r"));
    expect(res.rows.map((r) => [r.id, r.flagged])).toEqual([[clean, false], [flagged, true], [deeper, false]]);
  });

  it("puts old ads (first seen 60+ days ago, or reposted 3+ times) after fresh ones, same order otherwise", async () => {
    await market();
    const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
    const old = await rent({ price: 370, first_date: day(200) }); // −26%, but seen since spring
    const fresh21 = await rent({ price: 395, first_date: day(10) }); // −21%
    const fresh25 = await rent({ price: 375, first_date: day(10) }); // −25%
    await refresh();
    expect((await findDeals(pool, fresh("r"))).rows.map((r) => r.id)).toEqual([fresh25, fresh21, old]);
  });

  it("finds a flat the scraper flagged as a studio under Garsonieră, not under 1 room", async () => {
    await market("Botanica", 1);
    const flagged = await rent({ price: 380, rooms: 1 });
    await pool.query("UPDATE listing SET studio = true WHERE id = $1", [flagged]);
    await refresh();
    expect((await findDeals(pool, { ...fresh("r"), rooms: STUDIO })).rows.map((r) => r.id)).toEqual([flagged]);
    expect((await findDeals(pool, { ...fresh("r"), rooms: 1 })).total).toBe(0);
    const row = (await findDeals(pool, { ...fresh("r"), rooms: STUDIO })).rows[0]!;
    expect(dealLine(1, row, ro, "ro")).toContain("garsonieră");
  });

  it("filters on a new or an old building; houses only show without the filter", async () => {
    const NEW = "Construcţii noi";
    await market(); // old buildings
    for (let i = 0; i < 9; i++) await rent({ price: 500, housing_type: NEW });
    for (let i = 0; i < 9; i++) await rent({ price: 500, kind: "house" });
    const old = await rent({ price: 380 });
    const neu = await rent({ price: 380, housing_type: NEW });
    const house = await rent({ price: 380, kind: "house" });
    await refresh();
    const ids = async (st: object) => (await findDeals(pool, { ...fresh("r"), ...st })).rows.map((r) => r.id).sort();
    expect(await ids({ build: "n" })).toEqual([neu]);
    expect(await ids({ build: "o" })).toEqual([old]);
    expect(await ids({})).toEqual([old, neu, house].sort());
  });

  it("filters on a typed price range and a typed minimum", async () => {
    await market();
    const a = await rent({ price: 390 });
    const b = await rent({ price: 330 });
    await refresh();
    const ids = async (st: object) => (await findDeals(pool, { ...fresh("r"), ...st })).rows.map((r) => r.id).sort();
    expect(await ids({ min: 350 })).toEqual([a]);
    expect(await ids({ amount: 350 })).toEqual([b]);
    expect(await ids({ min: 300, amount: 400 })).toEqual([a, b].sort());
    expect(await ids({ min: 340, amount: 380 })).toEqual([]);
  });

  it("counts copies the nightly grouping missed once, but not different flats at the same price", async () => {
    await market();
    await rent({ price: 400, floor: 3 });
    await rent({ price: 400, floor: 3, images: ["other.jpg"] }); // same zone, rooms, m², floor, price
    await rent({ price: 400, floor: 4 }); // another flat
    await refresh();
    expect((await findDeals(pool, fresh("r"))).total).toBe(2);
  });

  it("pages five at a time", async () => {
    await market();
    for (let i = 0; i < 7; i++) await rent({ price: 300 + i * 10 });
    await refresh();
    const p0 = await findDeals(pool, fresh("r"));
    const p1 = await findDeals(pool, { ...fresh("r"), page: 1 });
    expect([p0.rows.length, p1.rows.length, p0.total]).toEqual([5, 2, 7]);
    expect(new Set([...p0.rows, ...p1.rows].map((r) => r.id)).size).toBe(7);
  });

  it("shuffles each search inside its band, keeps the order while paging, and starts anew from the filters", async () => {
    for (let i = 0; i < 4; i++) await market(); // enough at 500 to keep the median there
    for (let i = 0; i < 12; i++) await rent({ price: i ? 360 + i : 400 }); // −20.0% (same band) and −28% to −26%
    const deep = await rent({ price: 280 }); // −44%
    await refresh();
    const ids = async (seed: number) => {
      const pages = await Promise.all([0, 1, 2].map((page) => findDeals(pool, { ...fresh("r"), page, seed })));
      return pages.flatMap((p) => p.rows.map((r) => r.id));
    };
    const orders = await Promise.all([1, 2, 3, 4].map(ids));
    for (const o of orders) {
      expect(new Set(o).size).toBe(13); // no listing twice or lost between pages
      expect(o.at(-1)).toBe(deep); // shuffled inside the band only
    }
    expect(new Set(orders.map((o) => o.slice(0, 5).join())).size).toBe(4);
    expect(await ids(1)).toEqual(orders[0]);
    const round = (await pool.query("SELECT id FROM listing WHERE price = 400")).rows[0].id;
    expect(new Set(orders.map((o) => o.indexOf(round))).size).toBeGreaterThan(1); // not stuck at the end of the band

    // Through the bot: back to page 1 shows the same five; the filters button drops the seed.
    const b = await botHarness(pool, { id: 42 });
    const btn = (label: string) => b.last().reply_markup.inline_keyboard.flat().find((x: any) => x.text === label)!.callback_data;
    await b.press("c:l:r:0:0:0:0");
    const first = b.last().text;
    expect(btn("← Filtre")).toBe("c:k:r:0:0:0:0");
    await b.press(btn("Mai multe →"));
    expect(b.last().text).not.toBe(first);
    await b.press(btn("← Înapoi"));
    expect(b.last().text.split("\n\n")[1]).toBe(first.split("\n\n")[1]);
  });

  it("goes from service to results to page 2 to a card, in one message", async () => {
    await market();
    for (let i = 0; i < 6; i++) await rent({ price: 300 + i * 10 });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say("Caută acum");
    expect(b.last().text).toBe(ro.search.pickService);
    const kb = (p: any) => p.reply_markup.inline_keyboard.flat().map((x: any) => [x.text, x.callback_data ?? x.url]);
    expect(kb(b.last())[0]).toEqual(["Chirie lunară", "c:k:r:0:0:0:0"]);

    await b.press("c:k:r:0:0:0:0");
    expect(b.last().text).toContain("<b>Chirie lunară · tot Chișinăul · oricâte camere · orice preț</b>");
    expect(kb(b.last())).toContainEqual(["Arată cele mai bune oferte", "c:l:r:0:0:0:0"]);

    await b.press("c:z:r:0:0:0:0");
    expect(kb(b.last())).toContainEqual(["Botanica", "c:z:r:2:0:0:0"]);
    await b.press("c:z:r:2:0:0:0");
    expect(kb(b.last())).toContainEqual(["✓ Botanica", "c:z:r:0:0:0:0"]);

    await b.press("c:b:r:2:0:0:0");
    expect(b.last().text).toBe(ro.search.pickBuild);
    expect(kb(b.last())).toContainEqual(["Bloc nou", "c:k:r:2:0:0:0:n"]);

    await b.press("c:l:r:2:0:0:0");
    const page0 = b.last();
    expect(b.sent().at(-1)!.method).toBe("editMessageText");
    expect(page0.text).toMatch(/Oferte cu preț bun acum:\n\n1\. Botanica, 2 camere, 50 m², et\. \d+ – 3\d0 €\/lună \(−\d+%\)/);
    expect(kb(page0).map((x: any) => x[0])).toEqual(["1", "2", "3", "4", "5", "← Filtre", "Mai multe →", "Vezi toate pe site"]);

    const more = kb(page0).find((x: any) => x[0] === "Mai multe →")![1];
    expect(more).toMatch(/^c:l:r:2:0:0:1:x\d+$/);
    await b.press(more);
    expect(b.last().text).toContain("6. Botanica");
    expect(kb(b.last()).map((x: any) => x[0])).toEqual(["6", "← Înapoi", "Vezi toate pe site"]);

    const id = kb(b.last())[0][1].slice(2);
    await b.press(`o:${id}`);
    expect(b.sent().at(-1)!.method).toBe("sendMessage");
    expect(b.last().text).toMatch(/<b>🟢 Preț bun: cu \d+% mai ieftin/);

    const ev = await pool.query("SELECT kind, payload FROM tg_event WHERE kind IN ('search','open_listing') ORDER BY id");
    expect(ev.rows).toEqual([
      { kind: "search", payload: { svc: "r", zones: 2, rooms: 0, price: 0, page: 0, results: 6 } },
      { kind: "search", payload: { svc: "r", zones: 2, rooms: 0, price: 0, page: 1, results: 6 } },
      { kind: "open_listing", payload: { id: Number(id) } },
    ]);
  });

  it("shows the offers at once for a full typed search, the search card for less", async () => {
    await market();
    const deal = await rent({ price: 380 }); // −24%
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say("2 camere Botanica 400");
    expect(b.last().text).toMatch(/^<b>Chirie lunară · Botanica · 2 camere · până la 400 €\/lună<\/b>\nOferte cu preț bun acum/);
    expect(b.last().reply_markup.inline_keyboard[0]).toContainEqual({ text: "1", callback_data: `o:${deal}` });
    await b.say("2 camere Botanica"); // no price, no service word: the card, to pick the rest
    expect(b.last().text).toContain(ro.search.intro);
    const kb = b.last().reply_markup.inline_keyboard.flat().map((x: any) => x.callback_data);
    expect(kb).toContain(`c:l:r:${1 << ZONES.indexOf("Botanica")}:2:0:0`);
    const ev = await pool.query("SELECT payload FROM tg_event WHERE kind = 'text_search' ORDER BY id");
    expect(ev.rows.map((r) => r.payload)).toEqual([
      { svc: "r", zones: 1 << ZONES.indexOf("Botanica"), rooms: 2, amount: 400, direct: true },
      { svc: "r", zones: 1 << ZONES.indexOf("Botanica"), rooms: 2, amount: null, direct: false },
    ]);
  });

  it("the greeting's example opens that search, with offers", async () => {
    await market();
    await rent({ price: 380 });
    await refresh();
    for (const lang of ["ro", "ru"] as const) {
      const d = lang === "ro" ? ro : ru;
      const b = await botHarness(pool, { id: lang === "ro" ? 42 : 43, language_code: lang });
      await b.say("/start");
      expect(b.sent()[0]!.payload.text).toContain(d.start.example);
      await b.say(d.start.example);
      const text = b.last().text;
      expect(text, lang).toContain(d.search.found);
      expect(text).toContain(`${zoneName("Botanica", d)}`);
      expect(text).toMatch(/1\. /);
    }
  });

  it("offers to widen the search when nothing matches", async () => {
    await market();
    await rent({ price: 400 });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.press("c:l:r:1:0:3:0"); // Centru, up to 300
    expect(b.last().text).toContain(ro.search.none);
    const kb = b.last().reply_markup.inline_keyboard.flat().map((x: any) => [x.text, x.callback_data]);
    expect(kb).toEqual([["Tot orașul", "c:l:r:0:0:3:0"], ["Orice preț", "c:l:r:1:0:0:0"], ["← Filtre", "c:k:r:1:0:3:0"]]);
  });
});
