import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("022_cleanup migration", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  afterAll(() => pool.end());

  it("drops the unused tables, view and function", async () => {
    const r = await pool.query(
      `SELECT to_regclass('public.tg_alert') AS a, to_regclass('public.tg_sent') AS s,
              to_regclass('public.stats_history') AS h, to_regclass('public.avgvanzareprice') AS v,
              to_regprocedure('public.insert_daily_stats()') AS f`);
    expect(r.rows[0]).toEqual({ a: null, s: null, h: null, v: null, f: null });
  });

  it("keeps an excerpt instead of the raw ad JSON", async () => {
    const r = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'scrape_failure' ORDER BY column_name`);
    expect(r.rows.map((x) => x.column_name)).toEqual(["created_at", "excerpt", "id", "id_extern", "reason", "url"]);
  });

  it("can be re-run", async () => {
    const sql = (await import("node:fs")).readFileSync(
      new URL("../src/db/migration/022_cleanup.sql", import.meta.url), "utf8");
    await pool.query(sql);
  });
});
