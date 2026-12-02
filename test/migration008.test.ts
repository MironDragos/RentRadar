import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { slugify } from "../src/api/slug.js";
import { seed, addDrop } from "./helpers/seed.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("008_redesign migration", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  const enriched = async (id: number) =>
    (await pool.query("SELECT * FROM listing_enriched WHERE id = $1", [id])).rows[0];
  /** 2-room Botanica sales at 1000, 1100, … €/m² (50 m²). */
  const seedGroup = async (count: number) => {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) ids.push(await seed(pool, { price: (1000 + i * 100) * 50, m2: 50 }));
    return ids;
  };

  it("adds photo, map, floors and posted columns", async () => {
    const id = await seed(pool, { price: 50000, m2: 50, images: ["a1.jpg"], lat: 47.01, lon: 28.86, total_floors: 9 });
    await pool.query("UPDATE listing SET posted_at = '2026-11-27T10:26:39Z' WHERE id = $1", [id]);
    const r = (await pool.query("SELECT images, lat, lon, total_floors, posted_at FROM listing WHERE id = $1", [id])).rows[0];
    expect(r).toMatchObject({ images: ["a1.jpg"], lat: "47.010000", lon: "28.860000", total_floors: 9 });
    expect(r.posted_at).not.toBeNull();
  });

  it("fixes the Rîșcani spelling and can be re-run", async () => {
    const id = await seed(pool, { price: 50000, m2: 50, zone: "Rîșcani" });
    await pool.query(readFileSync("src/db/migration/008_redesign.sql", "utf8"));
    expect((await pool.query("SELECT zone FROM listing WHERE id = $1", [id])).rows[0].zone).toBe("Râșcani");
  });

  it("compares a listing with its zone, offer and room group", async () => {
    const ids = await seedGroup(11); // 1000..2000 €/m², mean 1500
    const r = await enriched(ids[0]!);
    expect(r).toMatchObject({ kind_group: "apartments", rooms_group: "2", price_per_m2: "1000.00" });
    expect(Number(r.zone_avg_price_m2)).toBe(1500);
    expect(Number(r.discount_pct)).toBeCloseTo(33.3, 1);
  });

  it("has no average for a group under 10 listings", async () => {
    const ids = await seedGroup(9);
    const r = await enriched(ids[0]!);
    expect(r.zone_avg_price_m2).toBeNull();
    expect(r.discount_pct).toBeNull();
  });

  it("keeps houses out of apartment averages", async () => {
    const ids = await seedGroup(11);
    for (let i = 0; i < 5; i++) await seed(pool, { kind: "house", price: 10000 * 100, m2: 100 });
    expect(Number((await enriched(ids[0]!)).zone_avg_price_m2)).toBe(1500);
  });

  it("leaves junk prices and inactive listings out of the average", async () => {
    const ids = await seedGroup(11);
    await seed(pool, { price: 400 * 50, m2: 50 }); // 400 €/m² sale: excluded
    await seed(pool, { price: 9000 * 50, m2: 50, active: false });
    expect(Number((await enriched(ids[0]!)).zone_avg_price_m2)).toBe(1500);
  });

  it("puts rooms 4+ and single rooms into their groups", async () => {
    const big = await seed(pool, { price: 100000, m2: 100, rooms: 5 });
    const room = await seed(pool, { price: 20000, m2: 15, kind: "room", rooms: 1 });
    const house = await seed(pool, { price: 100000, m2: 100, kind: "house" });
    expect((await enriched(big)).rooms_group).toBe("4+");
    expect((await enriched(room)).rooms_group).toBe("1");
    expect(await enriched(house)).toMatchObject({ kind_group: "houses", rooms_group: "all" });
  });

  it("shows the last drop, repost count and first seen date", async () => {
    const id = await seed(pool, { price: 90000, m2: 50, first_date: "2026-11-20" });
    await seed(pool, { price: 95000, m2: 50, canonical_id: id, first_date: "2026-10-01" });
    await addDrop(pool, id, 100000, 95000, "2026-11-01");
    await addDrop(pool, id, 95000, 90000, "2026-11-25");
    await addDrop(pool, id, 90000, 92000, "2026-11-28"); // a rise is not a drop
    const r = await enriched(id);
    expect(Number(r.last_drop_amount)).toBe(5000);
    const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    expect(day(r.last_drop_date)).toBe("2026-11-25");
    expect(r.repost_count).toBe(1);
    expect(day(r.first_seen)).toBe("2026-10-01");
  });

  it("creates zone_daily_stats", async () => {
    await pool.query(
      `INSERT INTO zone_daily_stats (date, city, zone, kind_group, offer_type, rooms_group, count, avg_price, avg_price_m2)
       VALUES (CURRENT_DATE, 'Chișinău', 'Botanica', 'apartments', 'Vând', '2', 3, 60000, 1200)`,
    );
    const r = (await pool.query("SELECT estimated FROM zone_daily_stats")).rows[0];
    expect(r.estimated).toBe(false);
  });

  it("treats a price more than 50% under the group as a typo, not a deal", async () => {
    await seedGroup(11); // average 1500
    const typo = await seed(pool, { price: 600 * 50, m2: 50 }); // 56% under the average incl. itself
    const cheap = await seed(pool, { price: 800 * 50, m2: 50 }); // 42% under
    expect((await enriched(typo)).discount_pct).toBeNull();
    expect(Number((await enriched(cheap)).discount_pct)).toBeGreaterThan(40);
  });

  it("treats monthly rent under €4/m² as junk", async () => {
    for (let i = 0; i < 10; i++) await seed(pool, { price: 500, m2: 50, offer: "De închiriat lunar" });
    const junk = await seed(pool, { price: 150, m2: 50, offer: "De închiriat lunar" }); // €3/m²
    const r = await enriched(junk);
    expect(Number(r.zone_avg_price_m2)).toBe(10);
    expect(r.discount_pct).toBeNull();
  });

  it("keeps row-level security on the view (runs as the caller)", async () => {
    const r = await pool.query(`SELECT reloptions FROM pg_class WHERE relname = 'listing_enriched'`);
    expect(r.rows[0].reloptions).toContain("security_invoker=on");
  });

  it("unifies cedilla spellings of zones and cities", async () => {
    const a = await seed(pool, { price: 50000, m2: 50, zone: "Rîşcani" });
    const b = await seed(pool, { price: 50000, m2: 50, zone: "Durleşti", city: "Chişinău" });
    await pool.query(readFileSync("src/db/migration/008_redesign.sql", "utf8"));
    const r = await pool.query(`SELECT id, zone, city FROM listing WHERE id = ANY($1) ORDER BY id`, [[a, b]]);
    expect(r.rows.map((x) => [x.zone, x.city])).toEqual([["Râșcani", "Chișinău"], ["Durlești", "Chișinău"]]);
  });

  it("matches TS slugify for every kind of name", async () => {
    const names = ["Râșcani", "Poșta Veche", "Bălți", "Ștefan Vodă", "ŞOLDĂNEŞTI", "Țînțăreni", "Îsăcești",
      "Çadır-Lunga", "Gölbaşı", "Rîşcani", "Posta Veche", "s\u0326tefan", "Vadul lui Vodă", "Ceadîr-Lunga"];
    for (const n of names) {
      const sql = (await pool.query("SELECT slugify($1) AS s", [n])).rows[0].s;
      expect(sql, n).toBe(slugify(n));
    }
    expect(slugify("Ștefan Vodă")).toBe("stefan-voda");
    expect(slugify("Çadır-Lunga")).toBe("cadir-lunga");
  });
});
