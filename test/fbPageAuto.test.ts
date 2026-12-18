// The Facebook Page from Vercel crons (src/promo/pageAuto.ts, /cron/fb-post, /cron/fb-comments).
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import type pg from "pg";
import type { Stored, Verified } from "../src/api/verify.js";
import { cronRouter } from "../src/api/cron.js";
import { isPermissionError, type Graph, type GraphWrite } from "../src/promo/fbGraph.js";
import { isClearRequest, lastDaily, PAGE_PLAN } from "../src/promo/pageAuto.js";
import { postText, RU_CTA } from "../src/promo/text.js";
import type { Pick } from "../src/promo/pick.js";
import { ddmm } from "../src/promo/links.js";
import { chisinauDate } from "../src/telegram/channel.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

const pick = (o: Partial<Pick>): Pick => ({
  id: 1, zone: "Botanica", rooms: 2, studio: false, m2: 54, price: 350, sim_median: 452, sim_diff_pct: -22.6,
  sim_saving: 102, floor: 4, total_floors: 9, housing_type: null, street: null,
  images: [], link: "https://999.md/ro/1", property_kind: "apartment", offer_type: "De închiriat lunar", ...o,
});

describe("Page plan and texts", () => {
  it("posts Monday to Friday: piata, links, sfat, links, nolinks", () => {
    expect(PAGE_PLAN).toEqual([null, "piata", "links", "sfat", "links", "nolinks", null]);
  });

  it("the offers post without links has no links line and only the invitation in Russian", () => {
    const t = postText(pick({ id: 1 }), [pick({ id: 2 }), pick({ id: 3 })], { followLine: true, hashtags: true, links: false });
    expect(t).not.toContain("Linkurile");
    expect(t).not.toContain("Ссылки");
    expect(t).toContain(RU_CTA);
  });

  it("answers only clear searches, never owners", () => {
    expect(isClearRequest("Caut chirie 2 camere Botanica până la 400 euro")).toBe(true);
    expect(isClearRequest("Botanica 2 camere 400")).toBe(true);
    expect(isClearRequest("Mulțumesc, foarte util")).toBe(false);
    expect(isClearRequest("Dau în chirie 2 camere Botanica 400 euro")).toBe(false);
  });

  it("reads the newest complete day of a metric", () => {
    const r = { data: [{ values: [{ value: 5, end_time: "2026-12-17T08:00:00+0000" }, { value: 9, end_time: "2026-12-18T08:00:00+0000" }] }] };
    expect(lastDaily(r)).toEqual({ date: "2026-12-17", value: 9 });
    expect(lastDaily({ data: [] })).toBeNull();
  });

  it("tells permission errors from the rest", () => {
    expect(isPermissionError({ ok: false, code: 200, message: "x" })).toBe(true);
    expect(isPermissionError({ ok: false, code: 190, message: "x" })).toBe(true);
    expect(isPermissionError({ ok: false, code: 1, message: "x" })).toBe(false);
    expect(isPermissionError({ ok: true, data: {} })).toBe(false);
  });
});

/** A fake Graph: answers GETs from `reads`, records every POST, refuses the paths in `refuse`. */
function fakeGraph(reads: Record<string, unknown> = {}, refuse: Record<string, GraphWrite> = {}) {
  const posts: { path: string; form: Record<string, string | Blob> }[] = [];
  const g: Graph = {
    pageId: "123",
    async get(path) { return reads[path] ?? null; },
    async post(path, form) {
      posts.push({ path, form });
      for (const [p, w] of Object.entries(refuse)) if (path.endsWith(p)) return w;
      if (path.endsWith("/photos")) return { ok: true, data: { id: "999", post_id: "123_999" } };
      return { ok: true, data: { id: `${path}-reply` } };
    },
  };
  return { g, posts };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("Page crons on the database", () => {
  const SECRET = "cron-test-secret";
  let pool: pg.Pool;
  const env = { ...process.env };
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(async () => {
    process.env.CRON_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = "bot";
    process.env.TELEGRAM_ADMIN_CHAT_ID = "42";
    await pool.query("TRUNCATE listing, price_history, fb_page_post, fb_page_comment, fb_insights_daily, fb_reply_query RESTART IDENTITY CASCADE");
  });
  afterEach(() => { process.env = { ...env }; });
  afterAll(() => pool.end());

  const today = chisinauDate();
  const rent = (price: number, o: object = {}) =>
    seed(pool, { price, m2: 50, offer: "De închiriat lunar", rooms: 2, lat: 46.98, lon: 28.87, ...o });
  const ok: Verified = { active: true, price: 0, sameAsDb: true, isRoom: false };
  const noPhotos = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;

  const appWith = (g: Graph, o: { now?: Date; sent?: string[]; verify?: (l: Stored) => Promise<Verified> } = {}) => {
    const app = express();
    const api = { sendMessage: async (_chat: unknown, text: string) => { o.sent?.push(text); return { message_id: 1 }; } };
    app.use("/cron", cronRouter({
      db: () => pool, graph: () => g, now: () => o.now ?? new Date(), telegram: () => api as any,
      verifyAd: o.verify ?? (async () => ok), fetch: noPhotos,
    }));
    return app;
  };
  const get = (app: express.Express, path: string) => request(app).get(path).set("Authorization", `Bearer ${SECRET}`);

  const offers = async () => {
    for (let i = 0; i < 9; i++) await rent(700);
    const ids = [await rent(560), await rent(480), await rent(520)];
    await pool.query("SELECT refresh_listing_card()");
    return ids;
  };

  it("posts the offers with the image, the links comment, records the listings, and only once a day", async () => {
    const ids = await offers();
    const { g, posts } = fakeGraph();
    const sent: string[] = [];
    const res = await get(appWith(g, { sent }), "/cron/fb-post?force=1&kind=links");
    expect(res.body).toMatchObject({ posted: true, status: "posted", kind: "links", postId: "123_999", commentId: "123_999/comments-reply" });
    expect(posts.map((p) => p.path)).toEqual(["123/photos", "123_999/comments"]);
    expect(posts[0]!.form.source).toBeInstanceOf(Blob);
    expect((posts[0]!.form.source as Blob).size).toBeGreaterThan(10_000);
    expect(String(posts[0]!.form.message)).toContain("Linkurile sunt în primul comentariu");
    for (const id of ids) expect(String(posts[1]!.form.message)).toContain(`/anunt/${id}?src=fb-page-${ddmm(today)}`);
    const row = (await pool.query("SELECT status, kind, post_id, listing_ids FROM fb_page_post")).rows[0];
    expect(row).toMatchObject({ status: "posted", kind: "links", post_id: "123_999" });
    expect([...row.listing_ids].sort()).toEqual([...ids].sort());
    expect(sent.at(-1)).toContain("https://www.facebook.com/123_999");
    // Again the same day: nothing.
    expect((await get(appWith(g), "/cron/fb-post?force=1&kind=links")).body).toMatchObject({ posted: false, status: "busy" });
    expect(posts).toHaveLength(2);
  });

  it("without pages_manage_posts: fails softly, sends the text to the admin chat, may retry later", async () => {
    await offers();
    const { g } = fakeGraph({}, { "/photos": { ok: false, code: 200, message: "(#200) requires pages_manage_posts" } });
    const sent: string[] = [];
    const res = await get(appWith(g, { sent }), "/cron/fb-post?force=1&kind=nolinks");
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ posted: false, status: "failed" });
    expect(sent[0]).toMatch(/pages_manage_posts/);
    expect(sent[0]).toContain("€/lună");
    expect(sent[0]).not.toContain("Primul comentariu");
    // A failed day can be tried again.
    const ok2 = fakeGraph();
    expect((await get(appWith(ok2.g), "/cron/fb-post?force=1&kind=nolinks")).body).toMatchObject({ posted: true });
    expect(ok2.posts.map((p) => p.path)).toEqual(["123/photos"]);
  });

  it("skips listings posted in the last 30 days and says so when there aren't 3 left", async () => {
    const ids = await offers();
    await pool.query("INSERT INTO fb_page_post (day, kind, status, listing_ids) VALUES ($1::date - 3, 'links', 'posted', $2)", [today, ids.slice(0, 1)]);
    const { g, posts } = fakeGraph();
    const sent: string[] = [];
    const res = await get(appWith(g, { sent }), "/cron/fb-post?force=1&kind=links");
    expect(res.body).toMatchObject({ posted: false, status: "skipped" });
    expect(posts).toHaveLength(0);
    expect(sent[0]).toMatch(/only 2 of 3/);
  });

  it("checks the hour and the weekday unless forced", async () => {
    const { g, posts } = fakeGraph();
    // Saturday 19 Dec 2026, 08:47 in Chișinău.
    expect((await get(appWith(g, { now: new Date("2026-12-19T06:47:00Z") }), "/cron/fb-post")).body).toMatchObject({ reason: "no Page post on this weekday" });
    // Wednesday, 07:47 in Chișinău (the summer cron in winter).
    expect((await get(appWith(g, { now: new Date("2026-12-16T05:47:00Z") }), "/cron/fb-post?summer=1")).body).toMatchObject({ reason: /only at 08:xx/ });
    // Wednesday 08:47: the tip, no links, no comment.
    const res = await get(appWith(g, { now: new Date("2026-12-16T06:47:00Z") }), "/cron/fb-post");
    expect(res.body).toMatchObject({ posted: true, kind: "sfat" });
    expect(posts.map((p) => p.path)).toEqual(["123/photos"]);
    expect(String(posts[0]!.form.message)).toMatch(/^Sfatul săptămânii/);
    expect((await get(appWith(g), "/cron/fb-post?force=1&kind=x")).status).toBe(400);
  });

  it("replies to a clear request with verified listings, forwards the rest, never twice", async () => {
    const [a] = await offers();
    const now = new Date();
    const recent = new Date(now.getTime() - 3_600_000).toISOString();
    const reads = {
      "123/published_posts": {
        data: [{
          id: "123_1", permalink_url: "https://www.facebook.com/p/1",
          comments: { data: [
            { id: "c1", message: "Caut 2 camere Botanica până la 600 euro", created_time: recent, from: { id: "u1", name: "Ana" } },
            { id: "c2", message: "Mersi, util", created_time: recent, from: { id: "u2", name: "Ion" } },
            { id: "c3", message: "Botanica 2 camere 600", created_time: "2026-01-01T10:00:00+0000", from: { id: "u3" } },
            { id: "c4", message: "noi", created_time: recent, from: { id: "123" } },
            { id: "c5", message: "Caut 2 camere Botanica 600 euro", created_time: recent, from: { id: "u5" }, comments: { data: [{ from: { id: "123" } }] } },
          ] },
        }],
      },
    };
    const { g, posts } = fakeGraph(reads);
    const sent: string[] = [];
    const res = await get(appWith(g, { sent }), "/cron/fb-comments");
    expect(res.body).toMatchObject({ ok: true, seen: 5, replied: 1, proposed: 1, skipped: 3 });
    expect(posts.map((p) => p.path)).toEqual(["c1/comments"]);
    expect(String(posts[0]!.form.message)).toContain(`/anunt/${a}?src=fb-reply-${ddmm(today)}-pagina`);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Mersi, util");
    expect(sent[0]).toContain("Nu pare o cerere");
    expect((await pool.query("SELECT variant FROM fb_reply_query")).rows).toEqual([{ variant: "pagina" }]);
    // Second run: all handled.
    expect((await get(appWith(g, { sent }), "/cron/fb-comments")).body).toMatchObject({ seen: 0, replied: 0 });
    expect(posts).toHaveLength(1);
  });

  it("without pages_manage_engagement the reply goes to the admin chat instead", async () => {
    await offers();
    const recent = new Date(Date.now() - 600_000).toISOString();
    const reads = { "123/published_posts": { data: [{ id: "123_1", comments: { data: [
      { id: "c1", message: "Caut 2 camere Botanica până la 600 euro", created_time: recent, from: { id: "u1" } },
    ] } }] } };
    const { g } = fakeGraph(reads, { "/comments": { ok: false, code: 200, message: "(#200) requires pages_manage_engagement" } });
    const sent: string[] = [];
    const res = await get(appWith(g, { sent }), "/cron/fb-comments");
    expect(res.body).toMatchObject({ replied: 0, proposed: 1, reason: /pages_manage_engagement/ });
    expect(sent[0]).toContain("Răspuns propus");
    expect(sent[0]).toContain("/anunt/");
  });

  it("says why when it can't read the posts", async () => {
    const { g } = fakeGraph();
    expect((await get(appWith(g), "/cron/fb-comments")).body).toMatchObject({ ok: false, reason: /published_posts n\/a/ });
  });

  it("stores the newest complete day of Insights, null for the metrics Meta refuses", async () => {
    const day = (v: number) => ({ data: [{ values: [{ value: v, end_time: "2026-12-18T08:00:00+0000" }] }] });
    const g: Graph = {
      pageId: "123",
      async get(path, params) {
        if (path === "123") return { followers_count: 4 };
        if (path !== "123/insights") return null;
        return ({ page_total_media_view_unique: day(120), page_media_view: day(300), page_daily_follows_unique: day(1) } as any)[params!.metric!] ?? null;
      },
    };
    const res = await get(appWith(g), "/cron/fb-snapshot");
    expect(res.body.insights).toEqual({ date: "2026-12-17", reach: 120, views: 300, engagements: null, follows: 1, unfollows: null });
    expect((await pool.query("SELECT to_char(date,'YYYY-MM-DD') d, reach, views, engagements FROM fb_insights_daily")).rows)
      .toEqual([{ d: "2026-12-17", reach: 120, views: 300, engagements: null }]);
  });
});
