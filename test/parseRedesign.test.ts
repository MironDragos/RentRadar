import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { parseAdView } from "../src/scraper/parse.js";
import { normalizeZone } from "../src/scraper/normalize.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { makeListing } from "./helpers/listing.js";
import { saveListing } from "../src/services/serviceListings.js";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/adview/${name}.json`, import.meta.url), "utf8"));

// Real ads carry these fields; the public fixtures don't, so tests add made-up values.
const withExtras = (a: any, extras: Record<string, unknown> = {}) => ({
  ...a,
  images: { value: ["a1.jpg", "b2.jpg", "notes.txt"] },
  mapPoint: { value: { lat: 47.01, lon: 28.86, zoom: 15 } },
  postedIso: "2026-11-27T12:26:39+02:00",
  ...extras,
});
const parsed = (a: any) => {
  const r = parseAdView(a);
  expect(r.ok).toBe(true);
  return (r as { listing: any }).listing;
};

describe("parser: redesign fields", () => {
  it("reads photos, map point, posted date and total floors", () => {
    expect(parsed(withExtras(fixture("sale-eur-botanica")))).toMatchObject({
      images: ["a1.jpg", "b2.jpg"], lat: 47.01, lon: 28.86, total_floors: 9,
      posted_at: "2026-11-27T12:26:39+02:00",
    });
  });

  it("drops an invalid map point", () => {
    const l = parsed(withExtras(fixture("sale-eur-botanica"), { mapPoint: { value: { zoom: 6, is_invalid: true } } }));
    expect(l).toMatchObject({ lat: null, lon: null });
  });

  it("gives an empty photo list when the ad has none", () => {
    const a = fixture("sale-eur-botanica");
    expect(parsed(a)).toMatchObject({ images: [], lat: null, lon: null, posted_at: null });
  });

  it("gives houses no total floors", () => {
    expect(parsed(withExtras(fixture("house-sale-land"))).total_floors).toBeNull();
  });

  it("spells Râșcani one way", () => {
    expect(normalizeZone("Rîșcani")).toBe("Râșcani");
    expect(normalizeZone("Botanica")).toBe("Botanica");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("saving redesign fields", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  it("stores and refreshes photos and the map point", async () => {
    const l = makeListing({ images: ["a.jpg"], lat: 47, lon: 28.8, total_floors: 9, posted_at: "2026-11-27T10:00:00Z" });
    await saveListing(l, pool);
    await saveListing({ ...l, images: ["a.jpg", "b.jpg"] }, pool);
    const r = (await pool.query("SELECT images, lat, total_floors, posted_at FROM listing WHERE id_extern = $1", [l.id_extern])).rows[0];
    expect(r.images).toEqual(["a.jpg", "b.jpg"]);
    expect(r).toMatchObject({ lat: "47.000000", total_floors: 9 });
    expect(r.posted_at).not.toBeNull();
  });
});
