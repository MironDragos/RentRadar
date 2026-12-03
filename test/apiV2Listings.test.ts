import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, addDrop } from "./helpers/seed.js";
import { app } from "../src/routes/routes.js";
import { slugify } from "../src/api/slug.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("GET /v2/listings", () => {
  let pool: pg.Pool;
  const id: Record<string, number> = {};

  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    // Botanica 2-room sales: 11 at 1000..2000 €/m² (50 m²) so the group has an average.
    for (let i = 0; i < 11; i++) {
      id[`bot${i}`] = await seed(pool, {
        price: (1000 + i * 100) * 50, m2: 50, floor: i % 5 + 1, total_floors: 5,
        images: i < 3 ? ["a.jpg"] : null, lat: i < 2 ? 47 : null, lon: i < 2 ? 28.8 : null,
        housing_type: i % 2 ? "Construcţii noi" : "Secundar",
      });
    }
    id.rascani3 = await seed(pool, { price: 90000, m2: 80, rooms: 3, zone: "Râșcani" });
    id.posta5 = await seed(pool, { price: 150000, m2: 120, rooms: 5, zone: "Poșta Veche" });
    id.rent = await seed(pool, { price: 400, m2: 45, offer: "De închiriat lunar", zone: "Centru" });
    id.daily = await seed(pool, { price: 30, m2: 40, offer: "De închiriat pe zi" });
    id.balti = await seed(pool, { price: 40000, m2: 50, city: "Bălți", zone: "Bălți" });
    id.inactive = await seed(pool, { price: 60000, m2: 50, active: false });
    id.house = await seed(pool, { kind: "house", price: 200000, m2: 150, zone: "Durlești", land: 6, levels: 2 });
    id.duplex = await seed(pool, { kind: "duplex", price: 120000, m2: 100, zone: "Durlești", land: 3, levels: 1 });
    id.repost = await seed(pool, { price: 52000, m2: 50, canonical_id: id.bot0 });
    id.old = await seed(pool, { price: 70000, m2: 50, rooms: 1, zone: "Ciocana", first_date: "2026-01-01" });
    await addDrop(pool, id.bot1!, 60000, 55000);
    await pool.query("SELECT refresh_listing_card()");
  });
  afterAll(() => pool.end());

  const get = (q = "") => request(app).get(`/v2/listings${q}`);
  const ids = async (q = "") => {
    const res = await get(q);
    expect(res.status).toBe(200);
    return res.body.items.map((x: any) => x.id).sort((a: number, b: number) => a - b);
  };
  const sorted = (...names: string[]) => names.map((n) => id[n]!).sort((a, b) => a - b);
  const bots = (pred: (i: number) => boolean = () => true) =>
    Array.from({ length: 11 }, (_, i) => i).filter(pred).map((i) => `bot${i}`);

  it("defaults to active canonical listings in Chișinău, any offer except daily", async () => {
    const res = await get("?limit=48");
    expect(res.body.total).toBe(17);
    expect(res.body).toMatchObject({ page: 1, pageSize: 48 });
    expect(await ids("?limit=48")).toEqual(
      sorted(...bots(), "rascani3", "posta5", "rent", "house", "duplex", "old"),
    );
  });

  it("returns card fields", async () => {
    const item = (await get(`?zones=botanica&sort=price_asc&limit=1`)).body.items[0];
    expect(item).toMatchObject({
      id: id.bot0, price_per_m2: 1000, zone: "Botanica", city: "Chișinău", thumb: "a.jpg",
      zone_avg_price_m2: 1500, repost_count: 1, total_floors: 5,
    });
    expect(item.discount_pct).toBeCloseTo(33.3, 1);
  });

  it("filters by offer, city and zone slugs", async () => {
    expect(await ids("?offer=rent")).toEqual(sorted("rent"));
    expect(await ids("?offer=daily")).toEqual(sorted("daily"));
    expect(await ids("?city=balti")).toEqual(sorted("balti"));
    expect(await ids("?city=all&zones=balti")).toEqual(sorted("balti"));
    expect(await ids("?zones=rascani,posta-veche")).toEqual(sorted("rascani3", "posta5"));
  });

  it("filters by kind and rooms (4 means 4+)", async () => {
    expect(await ids("?kind=houses")).toEqual(sorted("house", "duplex"));
    expect(await ids("?kind=duplex")).toEqual(sorted("duplex"));
    expect(await ids("?rooms=3,4&limit=48")).toEqual(sorted("rascani3", "posta5", "house", "duplex"));
    expect(await ids("?kind=apartments&rooms=1")).toEqual(sorted("old"));
  });

  it("ignores filters that don't apply to the chosen property type", async () => {
    expect(await ids("?kind=houses&rooms=2&floorMin=3&housing=new")).toEqual(sorted("house", "duplex"));
    expect((await ids("?kind=apartments&landMin=5&limit=48")).length).toBe(15);
  });

  it("filters by price, m², €/m² and land", async () => {
    expect(await ids("?priceMin=140000&priceMax=160000&limit=48")).toEqual(sorted("posta5"));
    expect(await ids("?m2Min=100&kind=apartments")).toEqual(sorted("posta5"));
    expect(await ids("?ppmMax=1150&zones=botanica")).toEqual(sorted("bot0", "bot1"));
    expect(await ids("?landMin=5&kind=houses")).toEqual(sorted("house"));
    expect(await ids("?levels=1&kind=houses")).toEqual(sorted("duplex"));
  });

  it("filters by floor, not first, not last and housing", async () => {
    expect(await ids("?zones=botanica&floorMin=5")).toEqual(sorted(...bots((i) => i % 5 === 4)));
    expect(await ids("?zones=botanica&notFirst=1&notLast=1")).toEqual(
      sorted(...bots((i) => i % 5 !== 0 && i % 5 !== 4)),
    );
    expect(await ids("?zones=botanica&housing=new")).toEqual(sorted(...bots((i) => i % 2 === 1)));
  });

  it("filters by signals", async () => {
    expect(await ids("?dropped=1")).toEqual(sorted("bot1"));
    expect(await ids("?photos=1")).toEqual(sorted("bot0", "bot1", "bot2"));
    expect(await ids("?withMap=1")).toEqual(sorted("bot0", "bot1"));
    expect(await ids("?belowAvg=1")).toEqual(sorted(...bots((i) => i < 5)));
    expect(await ids("?days=30&limit=48")).not.toContain(id.old);
  });

  it("includes inactive listings when asked", async () => {
    expect(await ids("?active=all&limit=48")).toContain(id.inactive);
  });

  it("sorts", async () => {
    const first = async (q: string) => (await get(`${q}&limit=1`)).body.items[0].id;
    expect(await first("?sort=price_desc")).toBe(id.house);
    expect(await first("?zones=botanica&sort=ppm_asc")).toBe(id.bot0);
    expect(await first("?sort=discount")).toBe(id.bot0);
    expect(await first("?sort=drop")).toBe(id.bot1);
    expect(await first("?kind=houses&sort=land_desc")).toBe(id.house);
  });

  it("paginates", async () => {
    const a = await get("?limit=5&page=1&sort=price_asc");
    const b = await get("?limit=5&page=2&sort=price_asc");
    expect(a.body.items).toHaveLength(5);
    expect(b.body.page).toBe(2);
    expect(a.body.items.map((x: any) => x.id)).not.toContain(b.body.items[0].id);
  });

  it("ignores junk input instead of failing", async () => {
    for (const q of ["?sort=constructor", "?kind=__proto__", "?kind=toString", "?landMin=", "?priceMax=abc",
      "?rooms=x,9", "?limit=99999", "?page=-3", "?city=constructor", "?zones=", "?offer=hasOwnProperty",
      "?floorMin=2.5", "?levels=1.5", "?floorMax=3000000000", "?days=99999999999", "?landMin=1e400",
      "?priceMax=1e30", "?page=1.5"]) {
      const res = await get(q);
      expect(res.status, q).toBe(200);
    }
    expect((await get("?limit=99999")).body.pageSize).toBe(48);
    expect((await get("?landMin=&limit=48")).body.total).toBe(17);
  });

  it("returns light map points and counts listings without a location", async () => {
    const res = await get("?view=map&zones=botanica");
    expect(res.body.points).toHaveLength(2);
    expect(res.body.points[0]).toEqual({ id: expect.any(Number), lat: 47, lon: 28.8, price: expect.any(Number), kind: "apartment", verdict: null });
    expect(res.body.withoutCoords).toBe(9);
    expect(res.body).toMatchObject({ total: 2, truncated: false });
  });

  it("never lets caches keep an error", async () => {
    const res = await request(app).get("/v2/listings/999999");
    expect(res.status).toBe(404);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("lets caches keep responses for an hour", async () => {
    expect((await get()).headers["cache-control"]).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
  });
  it("/v2/sitemap lists active, non-duplicate ids with their first day", async () => {
    const res = await request(app).get("/v2/sitemap");
    expect(res.status).toBe(200);
    const got = res.body.items.map((x: [number, string]) => x[0]);
    expect(got).toContain(id.bot0);
    expect(got).not.toContain(id.inactive);
    expect(got).not.toContain(id.repost);
    expect(res.body.items.find((x: [number, string]) => x[0] === id.old)[1]).toBe("2026-01-01");
  });
});

describe("slugify", () => {
  it("makes URL-safe names", () => {
    expect(slugify("Râșcani")).toBe("rascani");
    expect(slugify("Rîșcani")).toBe("riscani");
    expect(slugify("Poșta Veche")).toBe("posta-veche");
    expect(slugify("Bălți")).toBe("balti");
    expect(slugify("Durlești")).toBe("durlesti");
    expect(slugify("Chișinău")).toBe("chisinau");
    expect(slugify("Vadul lui Vodă")).toBe("vadul-lui-voda");
  });
});
