import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import { readFileSync } from "node:fs";
import { getTestPool, resetTestDb } from "./helpers/db.js";

const MIGRATION = readFileSync(
  new URL("../src/db/migration/005_phase1.sql", import.meta.url),
  "utf8",
);

async function insert(pool: pg.Pool, id: string, zone: string, title: string, rooms: number) {
  await pool.query(
    `INSERT INTO listing (id_extern, title, price, m2, zone, rooms, floor, offer_type, link)
     VALUES ($1, $2, 1000, 20, $3, $4, 1, 'Vând', 'x')`,
    [id, title, zone, rooms],
  );
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("005_phase1 migration", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    await insert(pool, "a", "Botanica", "Apartament cu 2 camere", 2);
    await insert(pool, "b", "Bălți", "Apartament cu 1 cameră", 1);
    await insert(pool, "c", "Durlești", "Apartament cu 3 camere", 3);
    await insert(pool, "d", "Centru", "O cameră, 16 m², 1 etaj", 0);
    // Re-run the migration so its backfill sees these legacy rows.
    await pool.query(MIGRATION);
  });
  afterAll(() => pool.end());

  const row = async (id: string) =>
    (await pool.query("SELECT * FROM listing WHERE id_extern = $1", [id])).rows[0];

  it("backfills city for Chișinău sectors and suburbs", async () => {
    expect((await row("a")).city).toBe("Chișinău");
    expect((await row("c")).city).toBe("Chișinău");
  });

  it("uses the zone as city outside Chișinău", async () => {
    expect((await row("b")).city).toBe("Bălți");
  });

  it("turns 'O cameră' rows into rooms=1, kind room", async () => {
    const r = await row("d");
    expect(r.rooms).toBe(1);
    expect(r.property_kind).toBe("room");
  });

  it("defaults property_kind to apartment", async () => {
    expect((await row("a")).property_kind).toBe("apartment");
  });

  it("creates scrape_run and scrape_failure tables", async () => {
    const r = await pool.query(
      "SELECT to_regclass('public.scrape_run') a, to_regclass('public.scrape_failure') b",
    );
    expect(r.rows[0].a).not.toBeNull();
    expect(r.rows[0].b).not.toBeNull();
  });
});
