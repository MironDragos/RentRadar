// POST /v2/promo/click (src/api/promo.ts, 026_promo_click.sql).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { app } from "../src/routes/routes.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("promo clicks", () => {
  let pool: pg.Pool;
  let id: number;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    id = await seed(pool, { price: 400, m2: 40, offer: "De închiriat lunar" });
  });
  afterAll(() => pool.end());
  const count = async () => Number((await pool.query("SELECT count(*) n FROM promo_click")).rows[0].n);
  const beacon = (body: object, ua = "Phone A", ip = "1.2.3.4") =>
    request(app).post("/v2/promo/click").set("Content-Type", "text/plain").set("User-Agent", ua)
      .set("X-Forwarded-For", ip).send(JSON.stringify(body));

  it("saves a beacon click (text/plain JSON) and answers uncached", async () => {
    const res = await beacon({ listing_id: id, src: "fb-preturimici-1412" });
    expect(res.status).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    const row = (await pool.query("SELECT listing_id, src, length(ua_hash) AS h FROM promo_click")).rows[0];
    expect(row).toEqual({ listing_id: id, src: "fb-preturimici-1412", h: 32 });
  });

  it("counts the same person, listing and src once per 30 minutes", async () => {
    const before = await count();
    expect((await beacon({ listing_id: id, src: "fb-preturimici-1412" })).body).toEqual({ saved: false });
    expect((await beacon({ listing_id: id, src: "fb-page-1412" })).body).toEqual({ saved: true }); // another src
    expect((await beacon({ listing_id: id, src: "fb-preturimici-1412" }, "Phone B")).body).toEqual({ saved: true }); // another person
    expect(await count()).toBe(before + 2);
    await pool.query("UPDATE promo_click SET created_at = created_at - interval '31 minutes'");
    expect((await beacon({ listing_id: id, src: "fb-preturimici-1412" })).body).toEqual({ saved: true });
  });

  it("accepts plain JSON too, refuses bad input, ignores unknown listings", async () => {
    expect((await request(app).post("/v2/promo/click").set("User-Agent", "Phone A").send({ listing_id: id, src: "fb-reply-1412" })).status).toBe(201);
    expect((await beacon({ listing_id: id, src: "bad src!" })).status).toBe(400);
    expect((await beacon({ listing_id: "x", src: "fb-a" })).status).toBe(400);
    expect((await request(app).post("/v2/promo/click").set("Content-Type", "text/plain").send("not json")).status).toBe(400);
    expect((await beacon({ listing_id: 999999, src: "fb-a" })).body).toEqual({ saved: false });
  });
});
