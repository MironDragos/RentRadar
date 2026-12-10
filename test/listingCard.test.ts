import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";
import { app } from "../src/routes/routes.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("listing_card snapshot", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  afterAll(() => pool.end());

  it("serves the API from a snapshot rebuilt by refresh_listing_card()", async () => {
    const a = await seed(pool, { price: 50000, m2: 50 });
    await pool.query("SELECT refresh_listing_card()");
    const b = await seed(pool, { price: 60000, m2: 50 });
    const ids = async () => (await request(app).get("/v2/listings")).body.items.map((x: any) => x.id);
    expect(await ids()).toEqual([a]);
    await pool.query("SELECT refresh_listing_card()");
    expect((await ids()).sort()).toEqual([a, b].sort());
  });

  it("has the listing_enriched columns first, then the price-check columns", async () => {
    const cols = async (t: string) =>
      (await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [t]))
        .rows.map((r) => r.column_name);
    const enriched = await cols("listing_enriched");
    expect(await cols("listing_card")).toEqual([
      ...enriched, "sim_n", "sim_scope", "sim_median", "sim_diff_pct", "sim_cheaper_share", "verdict", "sim_points",
    ]);
  });

  it("keeps active ads, ads seen in the last 30 days and apartments first seen in the last 90", async () => {
    const day = (n: number) => (new Date(Date.now() - n * 86400000)).toISOString().slice(0, 10);
    const active = await seed(pool, { price: 50000, m2: 50, first_date: day(400), last_check: day(400) });
    const recent = await seed(pool, { price: 50000, m2: 51, active: false, first_date: day(400), last_check: day(20) });
    const newish = await seed(pool, { price: 50000, m2: 52, active: false, first_date: day(80), last_check: day(60) });
    const old = await seed(pool, { price: 50000, m2: 53, active: false, first_date: day(400), last_check: day(100) });
    const oldRepost = await seed(pool, {
      price: 50000, m2: 50, active: false, canonical_id: active, first_date: day(80), last_check: day(60) });
    await pool.query("SELECT refresh_listing_card()");
    const ids = (await pool.query("SELECT id FROM listing_card")).rows.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([active, recent, newish]));
    expect(ids).not.toContain(old);
    expect(ids).not.toContain(oldRepost);
  });

  it("keeps row-level security on", async () => {
    const r = await pool.query(`SELECT relrowsecurity FROM pg_class WHERE relname = 'listing_card'`);
    expect(r.rows[0].relrowsecurity).toBe(true);
  });
});
