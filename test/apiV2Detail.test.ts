import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, addDrop } from "./helpers/seed.js";
import { app } from "../src/routes/routes.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("GET /v2/listings/:id", () => {
  let pool: pg.Pool;
  const id: Record<string, number> = {};

  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    id.main = await seed(pool, {
      price: 60000, m2: 50, images: ["a.jpg", "b.jpg"], lat: 47.02, lon: 28.83, total_floors: 9,
      first_date: "2026-11-01",
    });
    id.rep1 = await seed(pool, { price: 70000, m2: 50, canonical_id: id.main, first_date: "2026-09-01" });
    id.rep2 = await seed(pool, { price: 65000, m2: 50, canonical_id: id.main, first_date: "2026-10-01" });
    await addDrop(pool, id.main, 65000, 60000, "2026-11-20");
    id.near = await seed(pool, { price: 63000, m2: 52 }); // +5%: similar
    id.far = await seed(pool, { price: 80000, m2: 50 }); // +33%: not similar
    id.otherZone = await seed(pool, { price: 60000, m2: 50, zone: "Centru" });
    id.otherRooms = await seed(pool, { price: 60000, m2: 50, rooms: 3 });
    id.inactive = await seed(pool, { price: 60000, m2: 50, active: false });
    await pool.query("SELECT refresh_listing_card()");
  });
  afterAll(() => pool.end());

  const get = (x: string | number) => request(app).get(`/v2/listings/${x}`);

  it("returns the listing with its history, reposts and similar listings", async () => {
    const res = await get(id.main!);
    expect(res.status).toBe(200);
    expect(res.body.listing).toMatchObject({
      id: id.main, price: 60000, images: ["a.jpg", "b.jpg"], lat: 47.02, lon: 28.83,
      total_floors: 9, repost_count: 2, link: expect.stringContaining("999.md"),
      first_seen: "2026-09-01", last_drop_date: "2026-11-20", last_drop_amount: 5000,
    });
    expect(res.body.history).toEqual([{ date: "2026-11-20", old_price: 65000, new_price: 60000 }]);
    expect(res.body.reposts.map((r: any) => r.id)).toEqual([id.rep1, id.rep2]);
    expect(res.body.reposts[0]).toMatchObject({ first_date: "2026-09-01", price: 70000 });
  });

  it("answers 410 for an ad closed long ago, 404 for an unknown id, and still lists old reposts", async () => {
    const gone = await seed(pool, { price: 60000, m2: 50, active: false, first_date: "2025-01-01", last_check: "2025-02-01" });
    const oldRepost = await seed(pool, {
      price: 75000, m2: 50, active: false, canonical_id: id.main, first_date: "2025-01-01", last_check: "2025-02-01" });
    await pool.query("SELECT refresh_listing_card()");
    expect((await get(gone)).status).toBe(410);
    expect((await get(999999999)).status).toBe(404);
    const res = await get(id.main!);
    expect(res.body.reposts.map((r: any) => r.id)).toEqual([oldRepost, id.rep1, id.rep2]);
    await pool.query("DELETE FROM listing WHERE id = ANY($1)", [[gone, oldRepost]]);
    await pool.query("SELECT refresh_listing_card()");
  });

  it("leaves similar listings to /similar (no card list in the detail answer)", async () => {
    expect((await get(id.main!)).body).not.toHaveProperty("similar");
  });

  it("sends a repost to its apartment", async () => {
    const res = await get(id.rep1!);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ redirectTo: id.main });
  });

  it("answers 404 for unknown or malformed ids", async () => {
    for (const x of ["999999", "abc", "1.5", "-1"]) {
      const res = await get(x);
      expect(res.status, x).toBe(404);
      expect(res.body).toEqual({ error: "not_found" });
    }
  });

  it("returns an empty photo list when there are none", async () => {
    expect((await get(id.near!)).body.listing.images).toEqual([]);
  });

  it("still shows an inactive listing", async () => {
    expect((await get(id.inactive!)).body.listing.active).toBe(false);
  });
});
