import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { makeListing } from "./helpers/listing.js";
import { saveListing } from "../src/services/serviceListings.js";
import { app } from "../src/routes/routes.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("API", () => {
  let pool: pg.Pool;
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    const flat = { street: "cuza voda", houseNumber: "14", rooms: 2, floor: 3, m2: 60 };
    const seed = {
      canonical: makeListing({ ...flat, price: 100000, price_original: 100000 }),
      repost: makeListing({ ...flat, price: 95000, price_original: 95000 }),
      daily: makeListing({ offer_type: "De închiriat pe zi", price: 30, price_original: 30, street: "a" }),
      balti: makeListing({ city: "Bălți", zone: "Bălți", street: "b" }),
      room: makeListing({ property_kind: "room", rooms: 1, m2: 15, price: 20000, price_original: 20000, street: "c" }),
    };
    for (const [k, l] of Object.entries(seed)) {
      await saveListing(l, pool);
      // The repost appears a day after the original was last seen.
      if (k === "canonical") await pool.query("UPDATE listing SET last_check = CURRENT_DATE - 1");
      ids[k] = (await pool.query("SELECT id FROM listing WHERE id_extern = $1", [l.id_extern])).rows[0].id;
    }
  });
  afterAll(() => pool.end());

  const listIds = (body: any) => body.listing.map((l: any) => l.id).sort();

  it("lists only canonical Chișinău non-daily listings by default", async () => {
    const res = await request(app).get("/listings");
    expect(res.status).toBe(200);
    expect(listIds(res.body)).toEqual([ids.canonical, ids.room].sort());
    expect(Number(res.body.total[0].count)).toBe(2);
  });

  it("shows the apartment at its latest price", async () => {
    const res = await request(app).get("/listings");
    const apt = res.body.listing.find((l: any) => l.id === ids.canonical);
    expect(Number(apt.price)).toBe(95000);
  });

  it("returns daily rentals when asked", async () => {
    const res = await request(app).get("/listings").query({ offer_type: "De închiriat pe zi" });
    expect(listIds(res.body)).toEqual([ids.daily]);
  });

  it("includes other cities with city=all", async () => {
    const res = await request(app).get("/listings").query({ city: "all" });
    expect(listIds(res.body)).toEqual([ids.canonical, ids.balti, ids.room].sort());
  });

  it("filters by city", async () => {
    const res = await request(app).get("/listings").query({ city: "Bălți" });
    expect(listIds(res.body)).toEqual([ids.balti]);
  });

  it("filters by kind", async () => {
    const res = await request(app).get("/listings").query({ kind: "room" });
    expect(listIds(res.body)).toEqual([ids.room]);
  });

  it("lists an apartment's reposts", async () => {
    const res = await request(app).get(`/listings/${ids.canonical}/reposts`);
    expect(res.status).toBe(200);
    expect(res.body.map((r: any) => r.id)).toEqual([ids.repost]);
  });

  it("returns price history in date order", async () => {
    const res = await request(app).get(`/listings/${ids.canonical}/price_history`);
    expect(res.body).toHaveLength(1);
    expect(Number(res.body[0].new_price)).toBe(95000);
  });

  it("counts canonical listings only in stats", async () => {
    const res = await request(app).get("/stats");
    expect(res.status).toBe(200);
    expect(res.body.totalListings).toBe(4); // canonical, daily, balti, room — not the repost
  });

  it("never returns reposts as deals", async () => {
    const res = await request(app).get("/deals");
    expect(res.status).toBe(200);
    const dealIds = [...res.body.dealsVanzare, ...res.body.dealsChirie].map((d: any) => d.id);
    expect(dealIds).not.toContain(ids.repost);
  });
});
