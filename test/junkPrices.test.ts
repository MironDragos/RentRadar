// Junk prices (024_junk_prices.sql) and photo names with a query string (Dec 12 list, items 5-6).
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { failsSanityCheck, parseAdView } from "../src/scraper/parse.js";
import { runScrape } from "../src/scraper/runScrape.js";
import { saveListing } from "../src/services/serviceListings.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { makeListing } from "./helpers/listing.js";
import { seed } from "./helpers/seed.js";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/adview/${name}.json`, import.meta.url), "utf8"));

describe("sanity check: junk prices", () => {
  it("rejects daily rents under 15 €", () => {
    for (const p of [5, 7.5, 10, 12.5, 14.95]) expect(failsSanityCheck("De închiriat pe zi", p, 40)).toBe(true);
    for (const p of [15, 20, 39.5]) expect(failsSanityCheck("De închiriat pe zi", p, 40)).toBe(false);
  });

  it("rejects monthly rents above 50 €/m², keeps premium flats", () => {
    expect(failsSanityCheck("De închiriat lunar", 7000, 90)).toBe(true); // 77.8 €/m²
    expect(failsSanityCheck("De închiriat lunar", 4000, 20)).toBe(true);
    expect(failsSanityCheck("De închiriat lunar", 5800, 135)).toBe(false); // 43 €/m², Centru
    expect(failsSanityCheck("De închiriat lunar", 2500, 50)).toBe(false); // exactly 50
  });

  it("rejects a parsed daily ad at 100 MDL (5 €)", () => {
    const a = fixture("rent-daily-rascani");
    a.price = { ...a.price, value: { ...a.price.value, value: 100 } };
    expect(parseAdView(a)).toEqual({ ok: false, reason: "sanity_check" });
  });

});

describe("photos with a query string (ads posted around 2021)", () => {
  it("keeps the file name", () => {
    const a = {
      ...fixture("sale-eur-botanica"),
      images: { value: ["31f88656a802fab26a8b2fc7c8311bb1.jpg?metadata=%7B%22width%22%3A+450%7D", "b2.jpg", "x.txt?y=1"] },
    };
    const r = parseAdView(a);
    expect(r.ok && r.listing.images).toEqual(["31f88656a802fab26a8b2fc7c8311bb1.jpg", "b2.jpg"]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("junk prices in the database", () => {
  let pool: pg.Pool;
  beforeAll(() => { pool = getTestPool(); });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  const active = async (id: number) => (await pool.query("SELECT active FROM listing WHERE id = $1", [id])).rows[0].active;

  it("junk_price() matches the parser's new rules only", async () => {
    const r = await pool.query(`SELECT
      junk_price('De închiriat pe zi', 'apartment', 7.5, 40) AS daily,
      junk_price('De închiriat pe zi', 'house', 10, 120) AS daily_house,
      junk_price('De închiriat pe zi', 'apartment', 15, 40) AS daily_ok,
      junk_price('De închiriat lunar', 'apartment', 7000, 90) AS monthly,
      junk_price('De închiriat lunar', 'room', 4000, 20) AS room,
      junk_price('De închiriat lunar', 'house', 8500, 100) AS house_kept,
      junk_price('De închiriat lunar', 'apartment', 5800, 135) AS premium_ok,
      junk_price('Vând', 'house', 235000, 1200) AS sale_kept`);
    expect(r.rows[0]).toEqual({
      daily: true, daily_house: true, daily_ok: false, monthly: true, room: true,
      house_kept: false, premium_ok: false, sale_kept: false,
    });
  });

  it("a junk listing stays inactive when the list page shows it again", async () => {
    const junk = await seed(pool, { id_extern: "2000", price: 7.5, m2: 40, offer: "De închiriat pe zi", active: false });
    const fine = await seed(pool, { id_extern: "2001", price: 40, m2: 40, offer: "De închiriat pe zi", active: false });
    await runScrape({
      db: pool,
      collectLinks: async () => ({
        apartments: ["2000", "2001"].map((id) => ({ link: `https://999.md/ro/${id}`, price: null })), houses: [],
      }),
      scrape: async () => { throw new Error("not read"); },
      saveListing,
      markInactive: false,
    });
    expect(await active(junk)).toBe(false);
    expect(await active(fine)).toBe(true);
  });

  it("retires a stored ad when its re-read price fails the sanity check", async () => {
    await saveListing(makeListing({ id_extern: "3000", offer_type: "De închiriat pe zi", price: 40, price_original: 40, m2: 40 }), pool);
    const id = (await pool.query("SELECT id FROM listing WHERE id_extern = '3000'")).rows[0].id;
    await runScrape({
      db: pool,
      collectLinks: async () => ({ apartments: [{ link: "https://999.md/ro/3000", price: { amount: 150, currency: "MDL" } }], houses: [] }),
      scrape: async () => ({ ok: false, reason: "sanity_check" }),
      saveListing,
      markInactive: false,
    });
    expect(await active(id)).toBe(false);
  });
});
