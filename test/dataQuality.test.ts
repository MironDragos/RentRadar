import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { addDrop, seed } from "./helpers/seed.js";
import { markInactiveSince } from "../src/repositories/repositoryListings.js";
import { refreshSnapshot } from "../src/scraper/runScrape.js";

// The fixes from the data audit of 2026-12-04 (014_data_quality.sql and markInactiveSince).
describe.skipIf(!process.env.TEST_DATABASE_URL)("data quality", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  const refresh = () => pool.query("SELECT refresh_listing_card()");
  const card = async (id: number) =>
    (await pool.query(
      `SELECT canonical_id, repost_count, first_seen::text, last_drop_amount::float AS drop
       FROM listing_card WHERE id = $1`,
      [id],
    )).rows[0];

  it("retires ads that were never checked, not only ads checked before the run", async () => {
    const neverChecked = await seed(pool, { price: 50000, m2: 50 });
    const seenToday = await seed(pool, { price: 50000, m2: 50 });
    await pool.query("UPDATE listing SET last_check = NULL WHERE id = $1", [neverChecked]);
    const runStart = new Date(new Date().toISOString().slice(0, 10)); // today 00:00

    expect(await markInactiveSince(pool, runStart, ["apartment"])).toBe(1);
    const r = await pool.query("SELECT id, active FROM listing ORDER BY id");
    expect(r.rows).toEqual([{ id: neverChecked, active: false }, { id: seenToday, active: true }]);
  });

  it("treats identical ads online together as one apartment: the oldest ad", async () => {
    const copy = { price: 60000, m2: 55, floor: 4 };
    const first = await seed(pool, { ...copy, first_date: "2026-11-01" });
    const second = await seed(pool, copy);
    const third = await seed(pool, copy);
    const otherFloor = await seed(pool, { ...copy, floor: 5 }); // a different flat
    await refresh();

    expect(await card(first)).toMatchObject({ canonical_id: null, repost_count: 2, first_seen: "2026-11-01" });
    expect(await card(second)).toMatchObject({ canonical_id: first });
    expect(await card(third)).toMatchObject({ canonical_id: first });
    expect(await card(otherFloor)).toMatchObject({ canonical_id: null, repost_count: 0 });

    // What the site counts: two apartments, not four ads.
    const n = await pool.query("SELECT count(*)::int AS n FROM listing_card WHERE canonical_id IS NULL AND active");
    expect(n.rows[0].n).toBe(2);
  });

  it("does not group ads in different buildings, whatever their numbers", async () => {
    const flat = { price: 60000, m2: 55, floor: 4 };
    const a = await seed(pool, { ...flat, total_floors: 9 });
    const b = await seed(pool, { ...flat, total_floors: 16 }); // another block
    const c = await seed(pool, { ...flat, total_floors: 9, housing_type: "Construcţii noi" });
    const d = await seed(pool, { ...flat, total_floors: 9 });
    await pool.query("UPDATE listing SET house_number = '19/6' WHERE id = $1", [a]);
    await pool.query("UPDATE listing SET house_number = '19 / 6' WHERE id = $1", [d]); // same house, other spelling
    await refresh();
    expect(await card(a)).toMatchObject({ canonical_id: null, repost_count: 1 });
    expect(await card(b)).toMatchObject({ canonical_id: null, repost_count: 0 });
    expect(await card(c)).toMatchObject({ canonical_id: null, repost_count: 0 });
    expect(await card(d)).toMatchObject({ canonical_id: a });
  });

  it("does not group an inactive ad with an active one", async () => {
    const copy = { price: 60000, m2: 55, floor: 4 };
    const old = await seed(pool, { ...copy, active: false });
    const live = await seed(pool, copy);
    await refresh();
    expect(await card(old)).toMatchObject({ canonical_id: null });
    expect(await card(live)).toMatchObject({ canonical_id: null });
  });

  it("dates an ad found late by when it was posted", async () => {
    const id = await seed(pool, { price: 60000, m2: 55 }); // first_date: today
    await pool.query("UPDATE listing SET posted_at = '2026-10-15 09:00+02' WHERE id = $1", [id]);
    await refresh();
    expect((await card(id)).first_seen).toBe("2026-10-15");
  });

  it("ignores a typo price change as a drop, keeps a real one", async () => {
    const typo = await seed(pool, { price: 3400, m2: 50 });
    await addDrop(pool, typo, 34500, 3400); // 90% "drop": a typo
    const real = await seed(pool, { price: 40000, m2: 50 });
    await addDrop(pool, real, 45000, 40000);
    await refresh();
    expect((await card(typo)).drop).toBeNull();
    expect((await card(real)).drop).toBe(5000);
  });

  it("rebuilds the snapshot even when the role has a short statement timeout", async () => {
    const id = await seed(pool, { price: 60000, m2: 55 });
    await pool.query("ALTER ROLE CURRENT_USER SET statement_timeout = '1ms'");
    try {
      const fresh = getTestPool(); // new connections pick up the role setting
      try {
        await refreshSnapshot(fresh);
      } finally {
        await fresh.end();
      }
    } finally {
      await pool.query("ALTER ROLE CURRENT_USER RESET statement_timeout");
    }
    expect(await card(id)).toBeDefined();
  });
});
