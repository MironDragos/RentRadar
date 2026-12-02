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

  describe("reposts", () => {
    const apartment = { street: "spartacus", houseNumber: "36", rooms: 1, floor: 12, m2: 49 };
    // Simulates a day passing: every ad was last seen one day earlier.
    const nextDay = () => pool.query("UPDATE listing SET last_check = last_check - 1");

    it("links a repost of an inactive ad and moves the apartment to the new ad", async () => {
      const a = makeListing({ ...apartment, price: 100000, price_original: 100000 });
      await saveListing(a, pool);
      await pool.query("UPDATE listing SET active = false, last_check = CURRENT_DATE - 10 WHERE id_extern = $1", [a.id_extern]);

      const b = makeListing({ ...apartment, price: 90000, price_original: 90000 });
      expect(await saveListing(b, pool)).toBe("repost");

      const ra = await row(a.id_extern);
      const rb = await row(b.id_extern);
      expect(rb.canonical_id).toBe(ra.id);
      expect(ra.canonical_id).toBeNull();
      expect(ra.active).toBe(true);
      expect(Number(ra.price)).toBe(90000);
      expect(ra.link).toBe(`https://999.md/ro/${b.id_extern}`);
      const h = await history();
      expect(h).toHaveLength(1);
      expect(h[0]).toMatchObject({ property_id: ra.id });
      expect(Number(h[0].old_price)).toBe(100000);
      expect(Number(h[0].new_price)).toBe(90000);
    });

    it("gives the apartment the newest ad's photos, map point and floors", async () => {
      const a = makeListing({ ...apartment, images: ["old.jpg"], total_floors: 9 });
      await saveListing(a, pool);
      await pool.query("UPDATE listing SET active = false, last_check = CURRENT_DATE - 10 WHERE id_extern = $1", [a.id_extern]);
      const b = makeListing({ ...apartment, images: ["n1.jpg", "n2.jpg"], lat: 47.01, lon: 28.86, total_floors: 16,
        posted_at: "2026-12-01T10:00:00Z" });
      await saveListing(b, pool);
      const ra = await row(a.id_extern);
      expect(ra.images).toEqual(["n1.jpg", "n2.jpg"]);
      expect([Number(ra.lat), Number(ra.lon), ra.total_floors]).toEqual([47.01, 28.86, 16]);
      expect(ra.posted_at).not.toBeNull();
      // A later sighting without photos keeps the ones we have.
      await saveListing({ ...b, images: [], lat: null, lon: null, total_floors: null }, pool);
      expect((await row(a.id_extern)).images).toEqual(["n1.jpg", "n2.jpg"]);
    });

    it("does not link two ads of the same apartment online on the same day", async () => {
      const a = makeListing(apartment);
      const b = makeListing(apartment);
      expect(await saveListing(a, pool)).toBe("inserted");
      expect(await saveListing(b, pool)).toBe("inserted");
    });

    it("links a third repost to the original apartment", async () => {
      const a = makeListing(apartment);
      const b = makeListing(apartment);
      const c = makeListing(apartment);
      await saveListing(a, pool);
      await nextDay();
      await saveListing(b, pool);
      await nextDay();
      expect(await saveListing(c, pool)).toBe("repost");
      expect((await row(c.id_extern)).canonical_id).toBe((await row(a.id_extern)).id);
    });

    describe("houses", () => {
      const house = {
        street: "pacii", houseNumber: "2", zone: "Durlești", rooms: null, floor: null, m2: 200,
        land_area: 6, levels: 2, property_kind: "house" as const, housing_type: null,
      };

      it("stores land and levels", async () => {
        const h = makeListing({ ...house, price: 300000, price_original: 300000 });
        expect(await saveListing(h, pool)).toBe("inserted");
        expect(await row(h.id_extern)).toMatchObject({ rooms: null, floor: null, land_area: "6.00", levels: 2 });
      });

      it("links a house repost 10% cheaper the next day", async () => {
        const a = makeListing({ ...house, price: 300000, price_original: 300000 });
        await saveListing(a, pool);
        await nextDay();
        const b = makeListing({ ...house, price: 270000, price_original: 270000 });
        expect(await saveListing(b, pool)).toBe("repost");
        expect((await row(b.id_extern)).canonical_id).toBe((await row(a.id_extern)).id);
        expect(await history()).toHaveLength(1);
      });

      it("never links an apartment and a house at the same address", async () => {
        const a = makeListing({ street: "pacii", houseNumber: "2", zone: "Durlești", m2: 200, price: 300000, price_original: 300000 });
        await saveListing(a, pool);
        await nextDay();
        const h = makeListing({ ...house, price: 300000, price_original: 300000 });
        expect(await saveListing(h, pool)).toBe("inserted");
      });
    });

    it("does not link to an ad last seen more than 60 days ago", async () => {
      const a = makeListing(apartment);
      await saveListing(a, pool);
      await pool.query("UPDATE listing SET active = false, last_check = CURRENT_DATE - 70 WHERE id_extern = $1", [a.id_extern]);
      expect(await saveListing(makeListing(apartment), pool)).toBe("inserted");
    });

    it("keeps the apartment active while only the repost is seen", async () => {
      const a = makeListing(apartment);
      const b = makeListing(apartment);
      await saveListing(a, pool);
      await nextDay();
      await saveListing(b, pool);
      await pool.query("UPDATE listing SET last_check = CURRENT_DATE - 2");
      await saveListing(b, pool);
      const r = await pool.query(
        "SELECT active, last_check = CURRENT_DATE AS today FROM listing WHERE id_extern = $1",
        [a.id_extern],
      );
      expect(r.rows[0]).toEqual({ active: true, today: true });
    });

    it("does not flip-flop the price when old and new ads stay online", async () => {
      const a = makeListing({ ...apartment, price: 100000, price_original: 100000 });
      const b = makeListing({ ...apartment, price: 105000, price_original: 105000 });
      await saveListing(a, pool);
      await nextDay();
      await saveListing(b, pool); // repost: 1 price change
      for (let i = 0; i < 3; i++) {
        await saveListing(a, pool);
        await saveListing(b, pool);
      }
      expect(await history()).toHaveLength(1);
      expect(Number((await row(a.id_extern)).price)).toBe(105000);
    });

    it("switches to the older ad when the newest ad goes offline", async () => {
      const a = makeListing({ ...apartment, price: 100000, price_original: 100000 });
      const b = makeListing({ ...apartment, price: 105000, price_original: 105000 });
      await saveListing(a, pool);
      await nextDay();
      await saveListing(b, pool);
      await pool.query("UPDATE listing SET active = false WHERE id_extern = $1", [b.id_extern]);

      expect(await saveListing({ ...a, price: 90000, price_original: 90000 }, pool)).toBe("price_changed");
      const apt = await row(a.id_extern);
      expect(Number(apt.price)).toBe(90000);
      expect(apt.link).toBe(`https://999.md/ro/${a.id_extern}`);
    });

    it("records a price change when a legacy apartment is reposted", async () => {
      const a = makeListing({ ...apartment, price: 100000, price_original: 100000 });
      await saveListing(a, pool);
      await pool.query(
        "UPDATE listing SET price_original = NULL, currency = NULL, active = false, last_check = CURRENT_DATE - 5 WHERE id_extern = $1",
        [a.id_extern],
      );
      const b = makeListing({ ...apartment, price: 90000, price_original: 90000 });
      expect(await saveListing(b, pool)).toBe("repost");
      const h = await history();
      expect(h).toHaveLength(1);
      expect(Number(h[0].old_price)).toBe(100000);
      expect(Number(h[0].new_price)).toBe(90000);
    });

    it("does not record a change when a legacy apartment is reposted at the same EUR price", async () => {
      const a = makeListing({ ...apartment, price: 38461.54, price_original: 45000, currency: "USD" });
      await saveListing(a, pool);
      await pool.query(
        "UPDATE listing SET price_original = NULL, currency = NULL, last_check = CURRENT_DATE - 1 WHERE id_extern = $1",
        [a.id_extern],
      );
      const b = makeListing({ ...apartment, price: 38461.54, price_original: 45000, currency: "USD" });
      expect(await saveListing(b, pool)).toBe("repost");
      expect(await history()).toHaveLength(0);
    });

    it("does not link a second new ad when the apartment already has an ad online today", async () => {
      const a = makeListing(apartment);
      await saveListing(a, pool);
      await nextDay();
      const b = makeListing(apartment);
      const c = makeListing(apartment);
      expect(await saveListing(b, pool)).toBe("repost");
      expect(await saveListing(c, pool)).toBe("inserted");
    });
  });
});
