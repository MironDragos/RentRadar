import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";
import { app } from "../src/routes/routes.js";

const HERE = { lat: 46.98, lon: 28.87 };

describe.skipIf(!process.env.TEST_DATABASE_URL)("price check in the v2 API", () => {
  let pool: pg.Pool;
  let target: number, lonely: number, repost: number;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    for (const ppm of [900, 950, 1000, 1000, 1000, 1050, 1100, 1150, 1200])
      await seed(pool, { price: ppm * 50, m2: 50, ...HERE });
    target = await seed(pool, { price: 800 * 50, m2: 50, ...HERE });
    repost = await seed(pool, { price: 800 * 50, m2: 50, ...HERE, canonical_id: target });
    for (let i = 0; i < 3; i++) await seed(pool, { price: 50000, m2: 50, zone: "Ciocana", rooms: 4, ...HERE });
    lonely = await seed(pool, { price: 50000, m2: 50, zone: "Ciocana", rooms: 4, ...HERE });
    await pool.query("SELECT refresh_listing_card()");
  }, 30000);
  afterAll(() => pool.end());

  it("puts the verdict on every card", async () => {
    const res = await request(app).get("/v2/listings").query({ limit: 50 });
    const card = res.body.items.find((x: any) => x.id === target);
    expect(card).toMatchObject({
      verdict: "under", sim_n: 9, sim_scope: "zone", sim_median: 1000, sim_diff_pct: -20, sim_cheaper_share: 10,
    });
    expect(card.sim_points).toHaveLength(21);
    expect(card.sim_points[0]).toBe(900);
    expect(card.sim_points[20]).toBe(1200);
  });

  it("lists the similar ads, closest price first", async () => {
    const res = await request(app).get(`/v2/listings/${target}/similar`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ scope: "zone", n: 9, median: 1000, verdict: "under" });
    expect(res.body.values).toEqual([900, 950, 1000, 1000, 1000, 1050, 1100, 1150, 1200]);
    expect(res.body.items).toHaveLength(9);
    expect(res.body.items[0].price_per_m2).toBe(900);
    expect(res.body.items.map((x: any) => x.id)).not.toContain(target);
  });

  it("caps the list with ?limit", async () => {
    const res = await request(app).get(`/v2/listings/${target}/similar`).query({ limit: 2 });
    expect(res.body.items).toHaveLength(2);
    expect(res.body.values).toHaveLength(9);
  });

  it("says how many it found when there are too few for a verdict", async () => {
    const res = await request(app).get(`/v2/listings/${lonely}/similar`);
    expect(res.body).toMatchObject({ n: 3, verdict: null });
    expect(res.body.items).toHaveLength(3);
  });

  it("redirects reposts and 404s unknown ids", async () => {
    expect((await request(app).get(`/v2/listings/${repost}/similar`)).body).toEqual({ redirectTo: target });
    expect((await request(app).get("/v2/listings/999999/similar")).status).toBe(404);
    expect((await request(app).get("/v2/listings/abc/similar")).status).toBe(404);
  });
});
