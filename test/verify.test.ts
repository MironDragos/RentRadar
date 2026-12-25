// GET /v2/listings/:id/verify and verifyAd (src/api/verify.ts).
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import type pg from "pg";
import request from "supertest";
import { clearVerifyCache, verifyAd, verifyCached, VerifyUnknown, type Stored } from "../src/api/verify.js";
import { app } from "../src/routes/routes.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/adview/${name}.json`, import.meta.url), "utf8"));
/** A page the way the source site embeds the ad: `adView\":{…escaped JSON…}`. */
const page = (ad: unknown) => `<html><script>self.x="adView\\":${JSON.stringify(JSON.stringify(ad)).slice(1, -1)}"</script></html>`;
const fakeRes = (status: number, body: string, url = "https://999.md/ro/1") => {
  const r = new Response(body, { status });
  Object.defineProperty(r, "url", { value: url });
  return r;
};
const respond = (status: number, body: string) => vi.fn(async () => fakeRes(status, body)) as unknown as typeof fetch;

// rent-monthly-centru: 750 €/month, 1 room, Centru, apartment.
const ad = fixture("rent-monthly-centru");
const stored: Stored = { link: "https://999.md/ro/1", price: 750, m2: 0, rooms: 1, zone: "Centru", offer_type: "De închiriat lunar", property_kind: "apartment" };

describe("verifyAd", () => {
  let m2: number;
  beforeAll(async () => {
    const { parseAdView } = await import("../src/scraper/parse.js");
    const r = parseAdView(ad);
    m2 = r.ok ? r.listing.m2 : 0;
    stored.m2 = m2;
    stored.zone = r.ok ? r.listing.zone : null;
  });

  it("says active and same when the ad is online as stored", async () => {
    expect(await verifyAd(stored, respond(200, page(ad)))).toEqual({
      active: true, price: 750, sameAsDb: true, isRoom: false,
      description: null, conditions: { children: null, pets: null, deposit: null, term: null },
    });
  });

  it("gives the description and conditions of an online ad, without contacts", async () => {
    const body = { value: "Chirie Centru. Fără animale.\nGaj 1 lună. Tel: 069 123 456, vezi și 999.md/ro/123" };
    expect(await verifyAd(stored, respond(200, page({ ...ad, body })))).toMatchObject({
      active: true,
      description: "Chirie Centru. Fără animale.\nGaj 1 lună. Tel: , vezi și",
      conditions: { children: null, pets: ["Fără animale."], deposit: ["Gaj 1 lună."], term: null },
    });
    expect(await verifyAd(stored, respond(200, page({ ...ad, body, isExpired: true })))).toMatchObject({ description: null, conditions: null });
  });

  it("says not the same when the price changed", async () => {
    const changed = { ...ad, price: { ...ad.price, value: { ...ad.price.value, value: 690 } } };
    expect(await verifyAd(stored, respond(200, page(changed)))).toMatchObject({ active: true, price: 690, sameAsDb: false });
  });

  it("says inactive for a removed, expired or hidden ad", async () => {
    expect((await verifyAd(stored, respond(404, ""))).active).toBe(false);
    expect((await verifyAd(stored, respond(200, "<html>Anunțul nu există</html>"))).active).toBe(false);
    expect((await verifyAd(stored, respond(200, page({ ...ad, isExpired: true })))).active).toBe(false);
    expect((await verifyAd(stored, respond(200, page({ ...ad, state: "AD_STATE_HIDDEN" })))).active).toBe(false);
  });

  it("tells a single room apart", async () => {
    expect((await verifyAd({ ...stored, property_kind: "room" }, respond(200, page(fixture("room-botanica"))))).isRoom).toBe(true);
  });

  it("can't tell when the site rate-limits or errors", async () => {
    await expect(verifyAd(stored, respond(429, ""))).rejects.toBeInstanceOf(VerifyUnknown);
    await expect(verifyAd(stored, respond(503, ""))).rejects.toBeInstanceOf(VerifyUnknown);
    await expect(verifyAd(stored, vi.fn(async () => { throw new Error("ECONNRESET"); }) as any)).rejects.toBeInstanceOf(VerifyUnknown);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("GET /v2/listings/:id/verify", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(() => clearVerifyCache());
  afterAll(() => pool.end());

  it("checks once and keeps the answer an hour", async () => {
    const id = await seed(pool, { price: 750, m2: 40, offer: "De închiriat lunar" });
    const f = respond(404, "");
    const t0 = Date.now();
    expect(await verifyCached(pool as any, id, f, t0)).toMatchObject({ active: false });
    await verifyCached(pool as any, id, f, t0 + 59 * 60_000);
    expect(f).toHaveBeenCalledTimes(1);
    await verifyCached(pool as any, id, f, t0 + 61 * 60_000);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("answers 404 for an unknown id and 503 (not cached) when the source can't be read", async () => {
    expect((await request(app).get("/v2/listings/999999/verify")).status).toBe(404);
    expect((await request(app).get("/v2/listings/abc/verify")).status).toBe(404);
    const id = await seed(pool, { price: 750, m2: 40, offer: "De închiriat lunar" });
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(fakeRes(429, ""));
    const res = await request(app).get(`/v2/listings/${id}/verify`);
    expect(res.status).toBe(503);
    expect(res.headers["cache-control"]).toBe("no-store");
    spy.mockRestore();
  });
});
