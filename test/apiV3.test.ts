import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, addDrop } from "./helpers/seed.js";
import { app } from "../src/routes/routes.js";

const BOT = { lat: 46.98, lon: 28.87 };
const CEN = { lat: 47.02, lon: 28.83 };

describe.skipIf(!process.env.TEST_DATABASE_URL)("v3 API: offers, home, market", () => {
  let pool: pg.Pool;
  const id: Record<string, number> = {};
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    // Botanica, 2-room flats for sale: 9 at 1000 €/m², one at 800 (−20%), one at 700 (−30%).
    for (let i = 0; i < 9; i++) await seed(pool, { price: 50000, m2: 50, ...BOT, first_date: "2026-11-01" });
    id.cheap20 = await seed(pool, { price: 40000, m2: 50, ...BOT });
    id.cheap30 = await seed(pool, { price: 35000, m2: 50, ...BOT });
    // Monthly rents in Botanica: 9 at 400 €, one at 300 € (−25%, saving 100 €), one at 500 (over).
    for (let i = 0; i < 9; i++) await seed(pool, { offer: "De închiriat lunar", price: 400, m2: 50, ...BOT });
    id.rent = await seed(pool, { offer: "De închiriat lunar", price: 300, m2: 50, ...BOT });
    id.rentOver = await seed(pool, { offer: "De închiriat lunar", price: 500, m2: 50, ...BOT });
    // A Centru rent far away (outside the Botanica box) with a price cut.
    id.centru = await seed(pool, { offer: "De închiriat lunar", price: 450, m2: 50, zone: "Centru", ...CEN });
    await addDrop(pool, id.centru, 500, 450, "2026-11-20");
    // Houses and daily rents.
    for (let i = 0; i < 6; i++) await seed(pool, { kind: "house", price: 120000, m2: 120, ...BOT });
    for (let i = 0; i < 6; i++) await seed(pool, { offer: "De închiriat pe zi", price: 40, m2: 40, rooms: 1, ...BOT });
    await pool.query("SELECT refresh_listing_card()");
  }, 60000);
  afterAll(() => pool.end());

  const list = (q: Record<string, string>) => request(app).get("/v2/listings").query({ limit: "50", ...q });

  describe("listing filters and sorts", () => {
    it("filters by verdict and minimum discount", async () => {
      const under = await list({ offer: "sale", verdict: "under" });
      expect(under.body.items.map((x: any) => x.id).sort()).toEqual([id.cheap20, id.cheap30].sort());
      const deep = await list({ offer: "sale", verdict: "under", minDiff: "25" });
      expect(deep.body.items.map((x: any) => x.id)).toEqual([id.cheap30]);
    });

    it("sorts by discount and by € saving", async () => {
      const byValue = await list({ verdict: "under", sort: "value" });
      expect(byValue.body.items[0].id).toBe(id.cheap30);
      const bySaving = await list({ verdict: "under", sort: "saving" });
      // Sale: (1000 − 700) × 50 m² = 15 000 € beats the rent's 100 €.
      expect(bySaving.body.items[0]).toMatchObject({ id: id.cheap30, sim_saving: 15000 });
      expect(bySaving.body.items.at(-1)).toMatchObject({ id: id.rent, sim_saving: 100 });
    });

    it("keeps to a map box", async () => {
      const box = `${CEN.lat - 0.01},${CEN.lon - 0.01},${CEN.lat + 0.01},${CEN.lon + 0.01}`;
      const r = await list({ offer: "rent", bbox: box });
      expect(r.body.items.map((x: any) => x.id)).toEqual([id.centru]);
    });

    it("ignores a malformed box", async () => {
      const r = await list({ offer: "rent", bbox: "1,2,x" });
      expect(r.body.total).toBe(12);
    });

    it("gives map points their verdict", async () => {
      const r = await request(app).get("/v2/listings").query({ offer: "sale", view: "map" });
      expect(r.body.points.find((p: any) => p.id === id.cheap30)).toMatchObject({ verdict: "under" });
    });
  });

  describe("GET /v2/home", () => {
    it("sums each service in the site order", async () => {
      const r = await request(app).get("/v2/home");
      expect(r.status).toBe(200);
      expect(r.body.services.map((s: any) => s.key)).toEqual(["rent", "sale", "houses", "daily"]);
      const rent = r.body.services[0];
      expect(rent).toMatchObject({ n: 12, under: 1 });
      expect(r.body.services[1]).toMatchObject({ n: 11, under: 2, typicalPpm: 1000 });
      expect(r.body.services[2]).toMatchObject({ n: 6, typical: 120000 });
      expect(r.body.services[3]).toMatchObject({ n: 6, typical: 40 });
    });

    it("gives each zone a centre and typical prices", async () => {
      const r = await request(app).get("/v2/home");
      const bot = r.body.zones.find((z: any) => z.zone === "Botanica");
      expect(bot).toMatchObject({ lat: BOT.lat, lon: BOT.lon, rent: { "2": 400 }, salePpm: { "2": 1000 }, daily: { "1": 40 } });
    });
  });

  describe("GET /v2/market/:tab", () => {
    it("returns the extended statistics for monthly rents", async () => {
      const r = await request(app).get("/v2/market/chirie");
      expect(r.status).toBe(200);
      expect(r.body.key).toMatchObject({ active: 12, median: 400, underShare: 8, cutShare: 8 });
      const bot = r.body.sectors.find((s: any) => s.zone === "Botanica");
      expect(bot).toMatchObject({ n: 11, median: 400, rooms: { "2": 400 } });
      expect(r.body.yield.find((y: any) => y.zone === "Botanica")).toMatchObject({ rooms: { "2": 9.6 } });
      expect(r.body).toHaveProperty("trend");
      expect(r.body).toHaveProperty("supply");
      expect(r.body.cuts).toMatchObject({ share: 8, medianPct: 10 });
    });

    it("narrows to one sector", async () => {
      const r = await request(app).get("/v2/market/chirie").query({ zone: "centru" });
      expect(r.body.key.active).toBe(1);
    });

    it("uses €/m² for sales and covers houses and daily rents", async () => {
      expect((await request(app).get("/v2/market/vanzare")).body.key).toMatchObject({ medianPpm: 1000 });
      expect((await request(app).get("/v2/market/case")).body.key).toMatchObject({ active: 6, median: 120000 });
      expect((await request(app).get("/v2/market/zi")).body.key).toMatchObject({ active: 6, median: 40 });
    });

    it("404s an unknown tab", async () => {
      expect((await request(app).get("/v2/market/altceva")).status).toBe(404);
    });
  });
});
