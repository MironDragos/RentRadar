import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { app } from "../src/routes/routes.js";

type Row = {
  kind?: string; offer?: string; price: number; m2: number; zone: string; city?: string;
  land?: number | null; active?: boolean; canonicalOf?: string; rooms?: number | null; floor?: number | null;
};

describe.skipIf(!process.env.TEST_DATABASE_URL)("API with houses", () => {
  let pool: pg.Pool;
  let n = 0;
  const ids: Record<string, number> = {};
  let before: { stats: any; deals: any };

  const insert = async (name: string, r: Row) => {
    const house = (r.kind ?? "house") !== "apartment";
    const res = await pool.query(
      `INSERT INTO listing (id_extern, title, price, m2, zone, city, rooms, floor, offer_type, link,
         active, property_kind, land_area, levels, canonical_id, last_check)
       VALUES ($1, 'x', $2, $3, $4, $5, $6, $7, $8, 'x', $9, $10, $11, $12, $13, CURRENT_DATE) RETURNING id`,
      [
        `h${n++}`, r.price, r.m2, r.zone, r.city ?? "Chișinău",
        house ? null : (r.rooms ?? 2), house ? null : (r.floor ?? 3), r.offer ?? "Vând",
        r.active ?? true, r.kind ?? "house", house ? (r.land ?? 6) : null, house ? 2 : null,
        r.canonicalOf ? ids[r.canonicalOf] : null,
      ],
    );
    ids[name] = res.rows[0].id;
  };
  const get = async (path: string) => (await request(app).get(path)).body;

  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    await insert("apt1", { kind: "apartment", price: 100000, m2: 60, zone: "Botanica" });
    await insert("apt2", { kind: "apartment", price: 80000, m2: 50, zone: "Botanica" });
    await insert("aptRent", { kind: "apartment", offer: "De închiriat lunar", price: 400, m2: 50, zone: "Botanica" });
    before = { stats: await get("/stats"), deals: await get("/deals") };

    // 20 Durlești houses for sale, 100 m², €500..€1450 per m² (average €975).
    for (let i = 0; i < 20; i++) {
      await insert(`dur${i}`, { price: 50000 + i * 5000, m2: 100, zone: "Durlești", land: i });
    }
    await insert("ruin", { price: 25000, m2: 100, zone: "Durlești" }); // €250/m²
    await insert("inactive", { price: 40000, m2: 100, zone: "Durlești", active: false });
    await insert("repost", { price: 45000, m2: 100, zone: "Durlești", canonicalOf: "dur0" });
    await insert("houseRent", { offer: "De închiriat lunar", price: 800, m2: 120, zone: "Durlești" });
    for (let i = 0; i < 3; i++) await insert(`cio${i}`, { price: 40000, m2: 100, zone: "Ciorescu" });
    await insert("ialoveni", { price: 30000, m2: 100, zone: "Ialoveni", city: "Ialoveni" });
    await insert("duplex", { kind: "duplex", price: 60000, m2: 100, zone: "Durlești" });
  });
  afterAll(() => pool.end());

  it("leaves apartment stats and deals exactly as they were", async () => {
    const stats = await get("/stats");
    const deals = await get("/deals");
    const withoutHouses = ({ houses, dealsCase, ...rest }: any) => rest;
    expect(withoutHouses(stats)).toEqual(withoutHouses(before.stats));
    expect(withoutHouses(deals)).toEqual(withoutHouses(before.deals));
    expect(withoutHouses(stats).totalListings).toBe(3);
  });

  it("lists only houses with kind=houses", async () => {
    const body = await get("/listings?kind=houses&limit=100");
    const kinds = new Set(body.listing.map((l: any) => l.property_kind));
    expect([...kinds].sort()).toEqual(["duplex", "house"]);
  });

  it("lists only apartments with kind=apartments", async () => {
    const body = await get("/listings?kind=apartments&limit=100");
    expect(body.listing.map((l: any) => l.id).sort()).toEqual([ids.apt1, ids.apt2, ids.aptRent].sort());
  });

  it("filters by land", async () => {
    const body = await get("/listings?kind=houses&minLand=15&maxLand=17&limit=100");
    expect(body.listing.map((l: any) => l.id).sort()).toEqual([ids.dur15, ids.dur16, ids.dur17].sort());
  });

  it("sorts by land", async () => {
    const body = await get("/listings?kind=houses&sort=land_desc&limit=1");
    expect(body.listing[0].id).toBe(ids.dur19);
  });

  describe("dealsCase", () => {
    let deals: any[];
    beforeAll(async () => {
      deals = (await get("/deals")).dealsCase;
    });

    it("lists only Durlești houses below their zone average", () => {
      expect(deals.length).toBeGreaterThan(0);
      for (const d of deals) {
        expect(d.zone).toBe("Durlești");
        expect(Number(d.discount_pct)).toBeGreaterThan(0);
        expect(Number(d.price_per_m2)).toBeLessThan(Number(d.zone_avg_price_per_m2));
      }
    });

    it("ranks the biggest discount first", () => {
      const pcts = deals.map((d) => Number(d.discount_pct));
      expect(pcts).toEqual([...pcts].sort((a, b) => b - a));
      expect(deals[0].id).toBe(ids.dur0);
    });

    it("leaves out ruins, inactive houses, reposts and thin zones", () => {
      const got = deals.map((d) => d.id);
      for (const k of ["ruin", "inactive", "repost", "cio0", "ialoveni", "houseRent"]) {
        expect(got).not.toContain(ids[k]);
      }
    });

    it("computes the zone average without ruins", () => {
      // 20 houses €500..€1450 + duplex €600 → (19500 + 600) / 21
      expect(Number(deals[0].zone_avg_price_per_m2)).toBeCloseTo(20100 / 21, 1);
      expect(Number(deals[0].discount_pct)).toBeCloseTo((1 - 500 / (20100 / 21)) * 100, 1);
    });

    it("gives the fields the site and bot need", () => {
      expect(Object.keys(deals[0]).sort()).toEqual(
        ["discount_pct", "id", "land_area", "levels", "m2", "price", "price_per_m2", "property_kind",
          "zone", "zone_avg_price_per_m2"].sort(),
      );
    });
  });

  describe("stats.houses", () => {
    let houses: any;
    beforeAll(async () => {
      houses = (await get("/stats")).houses;
    });

    it("counts canonical Chișinău houses", () => {
      // 20 + ruin + inactive + rent + 3 Ciorescu + duplex = 27 (no repost, no Ialoveni)
      expect(houses.total).toBe(27);
    });

    it("averages monthly house rent", () => expect(houses.avgMonthlyRent).toBe(800));

    it("shows per-zone averages only for zones with 20+ houses", () => {
      expect(houses.perZone.map((z: any) => z.zone)).toEqual(["Durlești"]);
      expect(houses.perZone[0].count).toBeGreaterThanOrEqual(20);
    });
  });
});
