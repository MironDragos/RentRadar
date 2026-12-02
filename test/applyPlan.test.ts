import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { applyPlan, planLinks } from "../src/scripts/linkDuplicates.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("applyPlan", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    await pool.query(`
      INSERT INTO listing (id, id_extern, title, price, m2, zone, rooms, floor, offer_type, link,
                           street, house_number, first_date, last_check, active)
      VALUES
        (1, 'a', 'x', 98000, 49, 'Botanica', 1, 12, 'Vând', 'L1', 'spartacus', '36', '2026-09-01', '2026-09-10', false),
        (2, 'b', 'x', 98000, 49, 'Botanica', 1, 12, 'Vând', 'L2', 'spartacus', '36', '2026-09-15', '2026-09-30', false),
        (3, 'c', 'x', 105000, 49, 'Botanica', 1, 12, 'Vând', 'L3', 'spartacus', '36', '2026-10-05', '2026-12-01', true),
        (4, 'junk', 'x', 1, 50, 'Centru', 1, 1, 'sale', 'L4', 'z', '1', '2026-09-01', '2026-09-01', true)`);
    await pool.query("INSERT INTO price_history (property_id, old_price, new_price) VALUES (2, 99000, 98000)");

    const rows = (await pool.query("SELECT * FROM listing")).rows.map((x) => ({
      ...x, m2: Number(x.m2), price: Number(x.price),
      first_date: new Date(x.first_date), last_check: new Date(x.last_check),
    }));
    const client = await pool.connect();
    try {
      await applyPlan(client, planLinks(rows));
    } finally {
      client.release();
    }
  });
  afterAll(() => pool.end());

  it("links reposts to the first ad", async () => {
    const r = await pool.query("SELECT id, canonical_id FROM listing ORDER BY id");
    expect(r.rows).toEqual([
      { id: 1, canonical_id: null },
      { id: 2, canonical_id: 1 },
      { id: 3, canonical_id: 1 },
    ]);
  });

  it("moves the apartment to the newest ad's price and link, active if any ad is", async () => {
    const r = (await pool.query("SELECT price, link, active FROM listing WHERE id = 1")).rows[0];
    expect(r).toEqual({ price: "105000.00", link: "L3", active: true });
  });

  it("moves old history to the apartment and adds the recovered change", async () => {
    const r = await pool.query(
      "SELECT property_id, old_price::float AS old, new_price::float AS new FROM price_history ORDER BY id",
    );
    expect(r.rows).toEqual([
      { property_id: 1, old: 99000, new: 98000 },
      { property_id: 1, old: 98000, new: 105000 },
    ]);
  });
});
