import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";

const HERE = { lat: 46.98, lon: 28.87 };
// ~1.1 km north: inside 2 km. ~5.5 km north: outside.
const NEAR = { lat: 46.99, lon: 28.87 };
const FAR = { lat: 47.03, lon: 28.87 };

describe.skipIf(!process.env.TEST_DATABASE_URL)("similar-listings verdict", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  /** n sale flats, 2 rooms, 50 m², at `ppm` €/m² (overridable). */
  const many = async (n: number, ppm: number, r: Partial<SeedRow> = {}) => {
    for (let i = 0; i < n; i++) await seed(pool, { price: ppm * (r.m2 ?? 50), m2: 50, ...HERE, ...r });
  };
  const card = async (id: number) => {
    await pool.query("SELECT refresh_listing_card()");
    const r = await pool.query(
      `SELECT sim_n, sim_scope, sim_median::float AS median, sim_diff_pct::float AS diff, sim_cheaper_share,
              verdict, array_length(sim_points, 1) AS points FROM listing_card WHERE id = $1`, [id]);
    return r.rows[0];
  };

  it("uses the zone when it has 8 matches", async () => {
    await many(9, 1000);
    const id = await seed(pool, { price: 800 * 50, m2: 50, ...HERE });
    expect(await card(id)).toEqual({
      sim_n: 9, sim_scope: "zone", median: 1000, diff: -20, sim_cheaper_share: 10, verdict: "under", points: 21,
    });
  });

  it("widens to 2 km, then the city", async () => {
    await many(3, 1000);
    await many(6, 1000, { zone: "Ciocana", ...NEAR });
    await many(4, 1000, { zone: "Râșcani", ...FAR });
    const id = await seed(pool, { price: 1000 * 50, m2: 50, ...HERE });
    expect(await card(id)).toMatchObject({ sim_scope: "2km", sim_n: 9, verdict: "fair" });

    const noCoords = await seed(pool, { price: 1000 * 50, m2: 50, lat: null, lon: null });
    expect(await card(noCoords)).toMatchObject({ sim_scope: "city", sim_n: 14 });
  });

  it("gives no verdict under 5 matches", async () => {
    await many(4, 1000);
    const id = await seed(pool, { price: 500 * 50, m2: 50, ...HERE });
    expect(await card(id)).toMatchObject({ sim_n: 4, verdict: null });
  });

  it("draws the line at 10%", async () => {
    await many(9, 1000);
    const fair = await seed(pool, { price: 901 * 50, m2: 50, ...HERE });
    const under = await seed(pool, { price: 900 * 50, m2: 50, ...HERE });
    const over = await seed(pool, { price: 1100 * 50, m2: 50, ...HERE });
    expect((await card(fair)).verdict).toBe("fair");
    expect((await card(under)).verdict).toBe("under");
    expect((await card(over)).verdict).toBe("over");
  });

  it("only counts the same rooms, kind, building type and similar size", async () => {
    await many(5, 1000);
    await many(3, 500, { rooms: 3 });
    await many(3, 500, { rooms: 0 });
    await many(3, 500, { housing_type: "Construcţii noi" });
    await many(3, 500, { m2: 70 }); // more than 25% larger than 50 m²
    await many(3, 500, { kind: "house" });
    const id = await seed(pool, { price: 1000 * 50, m2: 50, ...HERE });
    expect(await card(id)).toMatchObject({ sim_n: 5, sim_scope: "city", median: 1000 });
  });

  it("matches houses on size, whatever their rooms", async () => {
    for (let i = 0; i < 8; i++) await seed(pool, { kind: "house", price: 150000, m2: 120, ...HERE });
    const id = await seed(pool, { kind: "house", price: 100000, m2: 130, ...HERE });
    expect(await card(id)).toMatchObject({ sim_n: 8, sim_scope: "zone", verdict: "under" });
  });

  it("compares the asked price for rents and €/m² for sales", async () => {
    for (let i = 0; i < 8; i++) await seed(pool, { offer: "De închiriat lunar", price: 500, m2: 40 + i, ...HERE });
    const rent = await seed(pool, { offer: "De închiriat lunar", price: 600, m2: 45, ...HERE });
    expect(await card(rent)).toMatchObject({ median: 500, diff: 20, verdict: "over" });

    for (let i = 0; i < 8; i++) await seed(pool, { offer: "De închiriat pe zi", price: 40, m2: 40, ...HERE });
    const day = await seed(pool, { offer: "De închiriat pe zi", price: 30, m2: 40, ...HERE });
    expect(await card(day)).toMatchObject({ median: 40, verdict: "under" });
  });

  it("skips reposts and inactive ads", async () => {
    await many(5, 1000);
    await many(5, 400, { active: false });
    const canonical = await seed(pool, { price: 1000 * 50, m2: 50, ...HERE });
    const repost = await seed(pool, { price: 400 * 50, m2: 50, ...HERE, canonical_id: canonical });
    expect(await card(canonical)).toMatchObject({ sim_n: 5, median: 1000 });
    expect(await card(repost)).toMatchObject({ sim_n: null, verdict: null });
  });

  it("gives junk prices and typos no verdict", async () => {
    await many(9, 2000);
    const junk = await seed(pool, { price: 300 * 50, m2: 50, ...HERE }); // under 500 €/m²
    const typo = await seed(pool, { price: 900 * 50, m2: 50, ...HERE }); // under half the median
    expect((await card(junk)).verdict).toBeNull();
    expect((await card(typo)).verdict).toBeNull();
    expect((await card(typo)).sim_n).toBe(9); // the junk ad is not counted either
  });

  it("never compares a studio with 1-room flats", async () => {
    await many(9, 1000, { rooms: 1, m2: 30 }); // 1-room flats at 1 000 €/m²
    const studio = await seed(pool, { price: 600 * 30, m2: 30, rooms: 0, ...HERE });
    await pool.query("SELECT refresh_listing_card()");
    const pairs = await pool.query("SELECT count(*)::int AS n FROM similar_pairs(ARRAY[$1::int])", [studio]);
    expect(pairs.rows[0].n).toBe(0);
    const c = (await pool.query("SELECT verdict, sim_n FROM listing_card WHERE id = $1", [studio])).rows[0];
    expect(c).toEqual({ verdict: null, sim_n: null });
  });
});
