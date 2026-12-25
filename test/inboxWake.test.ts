// GET /inbox-wake (src/api/inboxWake.ts): one signal per waiting message, nothing personal in it.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import type pg from "pg";
import { inboxWakeRouter } from "../src/api/inboxWake.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";

vi.mock("../src/db/db.js", () => ({ DB: {} }));

const NOON = new Date("2026-12-25T10:00:00Z");
const NIGHT = new Date("2026-12-25T21:30:00Z"); // 23:30 in Chișinău
const conv = (id: string, last: string, fromPage = false) => ({
  id, participants: { data: [{ id: "p1", name: "Ion Secret" }, { id: "PAGE" }] },
  messages: { data: [{ id: last, from: { id: fromPage ? "PAGE" : "p1" }, created_time: "2026-12-25T09:50:00Z", message: "text secret" }] },
});

describe("inbox wake", () => {
  let pool: pg.Pool;
  let secret: string;
  const env = { ...process.env };
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    process.env.GITHUB_DISPATCH_TOKEN = "gh-test";
    secret = (await pool.query("UPDATE inbox_wake SET pr = 79, signalled = '{}', status = NULL RETURNING secret")).rows[0].secret;
  });
  afterEach(() => { process.env = { ...env }; });

  function setup(o: { fb?: any[] | Error; ig?: any[] | Error; gh?: number; now?: Date; client?: null } = {}) {
    const gh = vi.fn(async () => new Response(o.gh && o.gh >= 400 ? "no" : null, { status: o.gh ?? 204 }));
    const get = vi.fn(async (path: string, params: any) => {
      if (path === "PAGE") return { instagram_business_account: { id: "IG" } };
      const data = (params.platform === "instagram" ? o.ig : o.fb) ?? [];
      if (data instanceof Error) throw data;
      return { data };
    });
    const app = express();
    app.use("/inbox-wake", inboxWakeRouter({
      db: () => pool, fetch: gh as any, now: () => o.now ?? NOON,
      inbox: () => (o.client === null ? null : { pageId: "PAGE", get, post: async () => { throw new Error("must never write"); } }),
    }));
    const call = (auth = `Bearer ${secret}`) => request(app).get("/inbox-wake").set("Authorization", auth);
    return { gh, get, call };
  }
  const saved = async () => (await pool.query("SELECT signalled, status FROM inbox_wake")).rows[0];

  it("refuses a missing or wrong secret without asking Meta", async () => {
    const { call, get, gh } = setup({ fb: [conv("t1", "m1")] });
    expect((await call("")).status).toBe(401);
    expect((await call("Bearer x")).status).toBe(401);
    expect(get).not.toHaveBeenCalled();
    expect(gh).not.toHaveBeenCalled();
  });

  it("signals a waiting message once, again for a newer one, and carries nothing personal", async () => {
    const a = setup({ fb: [conv("t1", "m1")] });
    const res = await a.call();
    expect(res.body).toEqual({ status: "signalled" });
    const [url, init] = a.gh.mock.calls[0] as any;
    expect(url).toMatch(/workflows\/wake\.yml\/dispatches$/);
    expect(JSON.parse(init.body)).toEqual({ ref: "main", inputs: { pr: "79" } });
    expect((await a.call()).body).toEqual({ status: "already signalled" });
    expect(a.gh).toHaveBeenCalledTimes(1);

    const b = setup({ ig: [conv("t1", "m2")] });
    expect((await b.call()).body).toEqual({ status: "signalled" });
    expect((await saved()).signalled).toEqual(["m2"]);
  });

  it("signals the person's message under a notice from Facebook, once", async () => {
    const t = conv("t1", "m1");
    t.messages.data.unshift({ id: "n1", from: { id: "PAGE" }, created_time: "2026-12-25T09:51:00Z", message: "Etichetă automată adăugată: Test." });
    const a = setup({ fb: [t] });
    expect((await a.call()).body).toEqual({ status: "signalled" });
    expect((await saved()).signalled).toEqual(["m1"]);
    expect((await a.call()).body).toEqual({ status: "already signalled" });
  });

  it("stays quiet when nobody waits, at night, without a pull request or a token", async () => {
    const quiet = setup({ fb: [conv("t1", "m1", true)] });
    expect((await quiet.call()).body).toEqual({ status: "nobody waiting" });
    const night = setup({ fb: [conv("t1", "m1")], now: NIGHT });
    expect((await night.call()).body).toEqual({ status: "outside hours" });
    const noToken = setup({ client: null });
    expect((await noToken.call()).status).toBe(500);
    await pool.query("UPDATE inbox_wake SET pr = NULL");
    const off = setup({ fb: [conv("t1", "m1")] });
    expect((await off.call()).body).toEqual({ status: "no pull request set" });
    for (const s of [quiet, night, noToken, off]) expect(s.gh).not.toHaveBeenCalled();
  });

  it("tries again after GitHub fails", async () => {
    const bad = setup({ fb: [conv("t1", "m1")], gh: 500 });
    expect((await bad.call()).status).toBe(502);
    expect((await saved()).signalled).toEqual([]);
    const ok = setup({ fb: [conv("t1", "m1")] });
    expect((await ok.call()).body).toEqual({ status: "signalled" });
  });

  it("one platform failing neither hides the other nor signals twice", async () => {
    await setup({ fb: [conv("t1", "m1")] }).call();
    const broken = setup({ fb: new Error("Meta 190: expired"), ig: [conv("t2", "m2")] });
    expect((await broken.call()).body.status).toBe("signalled; messenger: Meta 190: expired");
    const back = setup({ fb: [conv("t1", "m1")], ig: [conv("t2", "m2")] });
    expect((await back.call()).body).toEqual({ status: "already signalled" });
    expect(back.gh).not.toHaveBeenCalled();
  });
});
