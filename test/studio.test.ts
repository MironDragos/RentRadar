// Studio flag (025_studio.sql) and old ads last on the site's default order (Dec 12 list, items 9-10).
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import type pg from "pg";
import request from "supertest";
import { parseAdView } from "../src/scraper/parse.js";
import { saveListing } from "../src/services/serviceListings.js";
import { parseAmount } from "../src/telegram/budget.js";
import { app } from "../src/routes/routes.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { makeListing } from "./helpers/listing.js";
import { seed } from "./helpers/seed.js";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/adview/${name}.json`, import.meta.url), "utf8"));
const withBody = (a: any, ro: string, ru = "") => ({ ...a, body: { id: 13, value: { ro, ru, translated: ro } } });
const parsed = (a: any) => {
  const r = parseAdView(a);
  expect(r.ok).toBe(true);
  return (r as { listing: any }).listing;
};

describe("studio flag from the scraper", () => {
  const oneRoom = fixture("rent-monthly-centru"); // "Apartament cu 1 cameră"

  it("is set when the description says so, in Romanian or Russian", () => {
    expect(parsed(withBody(oneRoom, "Se dă în chirie garsonieră în bloc nou")).studio).toBe(true);
    expect(parsed(withBody(oneRoom, "Apartament tip studio, mobilat")).studio).toBe(true);
    expect(parsed(withBody(oneRoom, "", "Сдаётся гостинка на Ботанике")).studio).toBe(true);
    expect(parsed(withBody(oneRoom, "", "Квартира-студия, новый дом")).studio).toBe(true);
  });

  it("isn't set by other words, or on bigger flats", () => {
    expect(parsed(withBody(oneRoom, "Ideal pentru studenți, aproape de USM", "Для студентов")).studio).toBe(false);
    expect(parsed(oneRoom).studio).toBe(false);
    const twoRooms = fixture("sale-eur-slash-house"); // 2 rooms
    expect(parsed(withBody(twoRooms, "bucătărie-studio, garsonieră transformată")).studio).toBe(false);
  });
});

describe("typed budget amounts", () => {
  it("converts lei and dollars to €", () => {
    expect(parseAmount("400")).toBe(400);
    expect(parseAmount("8000 lei")).toBe(400);
    expect(parseAmount("10 mii lei")).toBe(500);
    expect(parseAmount("400 $")).toBe(342);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("studio and old ads in the database", () => {
  let pool: pg.Pool;
  beforeAll(() => { pool = getTestPool(); });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  it("stores the flag, and reaches the API's cards", async () => {
    await saveListing(makeListing({ id_extern: "s1", offer_type: "De închiriat lunar", price: 300, price_original: 300, rooms: 1, m2: 25, studio: true }), pool);
    await pool.query("SELECT refresh_listing_card()");
    const res = await request(app).get("/v2/listings?offer=rent");
    expect(res.body.items[0]).toMatchObject({ rooms: 1, studio: true });
  });

  it("025 backfills flats marked «Garsonieră» (rooms 0) and can be re-run", async () => {
    const studio = await seed(pool, { price: 300, m2: 25, rooms: 0, offer: "De închiriat lunar" });
    const flat = await seed(pool, { price: 300, m2: 25, rooms: 1, offer: "De închiriat lunar" });
    await pool.query("UPDATE listing SET studio = false");
    await pool.query(readFileSync(new URL("../src/db/migration/025_studio.sql", import.meta.url), "utf8"));
    const r = await pool.query("SELECT id, studio FROM listing ORDER BY id");
    expect(r.rows).toEqual([{ id: studio, studio: true }, { id: flat, studio: false }]);
  });

  it("lists old ads after fresh ones on the default order, but not on an explicit sort", async () => {
    const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
    const old = await seed(pool, { price: 50000, m2: 50, first_date: day(200) });
    const fresh = await seed(pool, { price: 60000, m2: 50, first_date: day(5) });
    const reposted = await seed(pool, { price: 70000, m2: 50, first_date: day(2) });
    for (let i = 0; i < 3; i++) await seed(pool, { price: 70000, m2: 50, canonical_id: reposted, active: false, first_date: day(2) });
    await pool.query("SELECT refresh_listing_card()");
    const ids = async (q = "") => (await request(app).get(`/v2/listings${q}`)).body.items.map((x: any) => x.id);
    expect(await ids()).toEqual([fresh, reposted, old]);
    expect(await ids("?sort=price_asc")).toEqual([old, fresh, reposted]);
  });
});
