import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("007_houses migration", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  const insert = (id: string, kind: string, price: number, m2: number, extra = "") =>
    pool.query(
      `INSERT INTO listing (id_extern, title, price, m2, zone, rooms, floor, offer_type, link, property_kind${extra ? ", land_area, levels" : ""})
       VALUES ($1, 'x', $2, $3, 'Botanica', ${kind === "house" ? "NULL, NULL" : "2, 3"}, 'Vând', 'x', $4${extra})`,
      [id, price, m2, kind],
    );

  it("stores a house with no rooms or floor, with land and levels", async () => {
    await insert("h", "house", 300000, 150, ", 6, 2");
    const r = await pool.query("SELECT rooms, floor, land_area, levels FROM listing WHERE id_extern = 'h'");
    expect(r.rows[0]).toEqual({ rooms: null, floor: null, land_area: "6.00", levels: 2 });
  });

  it("adds links_by_category to scrape_run", async () => {
    const r = await pool.query(
      "INSERT INTO scrape_run (started_at, links_found, links_by_category) VALUES (now(), 2, '{\"houses\":1}') RETURNING links_by_category",
    );
    expect(r.rows[0].links_by_category).toEqual({ houses: 1 });
  });
});
