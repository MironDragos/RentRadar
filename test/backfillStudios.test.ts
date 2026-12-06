// One-off studio backfill: re-read 1-room apartments, mark studios as rooms 0.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";
import { backfillStudios } from "../src/scripts/backfillStudios.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("studio backfill", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(async () => { await pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE"); });
  afterAll(() => pool.end());

  const scrapeWith = (studioLinks: string[]) => async (link: string) =>
    ({ ok: true, listing: { rooms: studioLinks.includes(link) ? 0 : 1 } }) as any;

  it("finds studios in a dry run without writing, and marks them with --apply", async () => {
    const studio = await seed(pool, { id_extern: "1001", price: 250, m2: 22, rooms: 1, offer: "De închiriat lunar" });
    const flat = await seed(pool, { id_extern: "1002", price: 300, m2: 38, rooms: 1, offer: "De închiriat lunar" });
    await seed(pool, { id_extern: "1003", price: 400, m2: 50, rooms: 2, offer: "De închiriat lunar" }); // not read
    const scrape = scrapeWith(["https://999.md/ro/1001"]);

    const dry = await backfillStudios(pool, { apply: false }, scrape);
    expect(dry).toMatchObject({ before: 0, after: 0, read: 2, studios: 1, failed: 0, rateLimited: false });
    expect((await pool.query("SELECT count(*)::int n FROM listing WHERE rooms = 0")).rows[0].n).toBe(0);

    const run = await backfillStudios(pool, { apply: true }, scrape);
    expect(run).toMatchObject({ before: 0, after: 1, studios: 1 });
    const rooms = (await pool.query("SELECT id, rooms FROM listing WHERE id = ANY($1) ORDER BY id", [[studio, flat]])).rows;
    expect(rooms).toEqual([{ id: studio, rooms: 0 }, { id: flat, rooms: 1 }]);
    expect((await pool.query("SELECT rooms FROM listing_card WHERE id = $1", [studio])).rows[0].rooms).toBe(0);
  });

  it("stops at a rate limit and writes only what it found before", async () => {
    await seed(pool, { id_extern: "2001", price: 250, m2: 20, rooms: 1 });
    await seed(pool, { id_extern: "2002", price: 250, m2: 21, rooms: 1 });
    const s = await backfillStudios(pool, { apply: true, concurrency: 1 }, async (link) => {
      if (link.endsWith("2002")) throw new Error("RATE_LIMITED");
      return { ok: true, listing: { rooms: 0 } } as any;
    });
    const second = (await pool.query("SELECT id FROM listing WHERE id_extern = '2002'")).rows[0].id;
    expect(s).toMatchObject({ read: 1, studios: 1, rateLimited: true, after: 1, resumeFrom: second });
    // Resuming from there reads only what is left.
    const seen: string[] = [];
    await backfillStudios(pool, { apply: false, fromId: s.resumeFrom! }, async (link) => { seen.push(link); return { ok: true, listing: { rooms: 1 } } as any; });
    expect(seen).toEqual(["https://999.md/ro/2002"]);
  });
});
