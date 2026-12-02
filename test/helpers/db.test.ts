import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./db.js";

describe("getTestPool", () => {
  it("refuses a Supabase URL", () => {
    expect(() =>
      getTestPool("postgres://x@aws-1.pooler.supabase.com:6543/db"),
    ).toThrow("Refusing to run tests against Supabase");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("resetTestDb", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  afterAll(() => pool.end());

  it("creates the schema from the migrations", async () => {
    await resetTestDb(pool);
    const r = await pool.query("SELECT to_regclass('public.listing') AS t");
    expect(r.rows[0].t).not.toBeNull();
  });
});
