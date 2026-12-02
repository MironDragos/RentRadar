import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { makeListing } from "./helpers/listing.js";
import { saveListing } from "../src/services/serviceListings.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("saveListing", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  const row = async (idExtern: string) =>
    (await pool.query("SELECT * FROM listing WHERE id_extern = $1", [idExtern])).rows[0];
  const history = async () =>
    (await pool.query("SELECT * FROM price_history ORDER BY id")).rows;

  it("inserts a new listing with its original price", async () => {
    const l = makeListing({ price_original: 117000, currency: "USD", price: 100000 });
    expect(await saveListing(l, pool)).toBe("inserted");
    const r = await row(l.id_extern);
    expect(Number(r.price_original)).toBe(117000);
    expect(r.currency).toBe("USD");
    expect(r.city).toBe("Chișinău");
    expect(r.property_kind).toBe("apartment");
    expect(await history()).toHaveLength(0);
  });

  it("records a price change in EUR when the original price changes", async () => {
    const l = makeListing();
    await saveListing(l, pool);
    const out = await saveListing({ ...l, price: 95000, price_original: 95000 }, pool);
    expect(out).toBe("price_changed");
    const h = await history();
    expect(h).toHaveLength(1);
    expect(Number(h[0].old_price)).toBe(100000);
    expect(Number(h[0].new_price)).toBe(95000);
    expect(h[0].property_id).toBe((await row(l.id_extern)).id);
    expect(Number((await row(l.id_extern)).price)).toBe(95000);
  });

  it("returns unchanged when the price is the same", async () => {
    const l = makeListing();
    await saveListing(l, pool);
    await saveListing({ ...l, price: 95000, price_original: 95000 }, pool);
    expect(await saveListing({ ...l, price: 95000, price_original: 95000 }, pool)).toBe("unchanged");
    expect(await history()).toHaveLength(1);
  });

  it("initializes legacy rows without recording a price change", async () => {
    const l = makeListing({ price_original: 117000, currency: "USD", price: 100000 });
    await pool.query(
      `INSERT INTO listing (id_extern, title, price, m2, zone, rooms, floor, offer_type, link)
       VALUES ($1, 'old', 99999.99, 60, 'Botanica', 2, 3, 'Vând', 'x')`,
      [l.id_extern],
    );
    expect(await saveListing(l, pool)).toBe("initialized");
    expect(await history()).toHaveLength(0);
    const r = await row(l.id_extern);
    expect(Number(r.price_original)).toBe(117000);
    expect(Number(r.price)).toBe(100000);
  });

  it("ignores EUR drift when the original price is unchanged", async () => {
    const l = makeListing({ price_original: 1000, currency: "USD", price: 854.7 });
    await saveListing(l, pool);
    await pool.query("UPDATE listing SET price = 800 WHERE id_extern = $1", [l.id_extern]);
    expect(await saveListing(l, pool)).toBe("unchanged");
    expect(await history()).toHaveLength(0);
  });

  it("marks a seen listing active and checked today", async () => {
    const l = makeListing();
    await saveListing(l, pool);
    await pool.query(
      "UPDATE listing SET active = false, last_check = CURRENT_DATE - 5 WHERE id_extern = $1",
      [l.id_extern],
    );
    await saveListing(l, pool);
    const r = await pool.query(
      "SELECT active, last_check = CURRENT_DATE AS today FROM listing WHERE id_extern = $1",
      [l.id_extern],
    );
    expect(r.rows[0]).toEqual({ active: true, today: true });
  });
});
