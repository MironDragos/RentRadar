// Bot v2, phase 6: "Urmărește" and the nightly watch check.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { Api } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";
import { botHarness, fakeApi, type Call } from "./helpers/telegram.js";
import { MAX_WATCHES, cardButtonsWithWatch, checkWatches, watchesScreen } from "../src/telegram/watch.js";
import { liveCheckWith, type Check, type Verify } from "../src/telegram/verify.js";
import type { Listing } from "../src/types/listing.js";
import { ro } from "../src/telegram/i18n/ro.js";

/** The watched ad as we have it, and the same ad as the live page gives it. */
const checked = { link: "https://999.md/ro/1", price: 50000, m2: 50, zone: "Botanica", rooms: 2, offer_type: "Vând" };
const page = { ok: true as const, listing: { price: 50000, m2: 50, zone: "Botanica", rooms: 2, offer_type: "Vând" } as Listing };
const parseError = liveCheckWith(async () => ({ ok: false, reason: "parse_error: x" }));

describe("checking a watched ad live", () => {
  it("says gone only when the page has no ad, unknown when we can't read it", async () => {
    expect(await parseError(checked)).toBe("unknown");
    expect(await liveCheckWith(async () => ({ ok: false, reason: "missing_floor" }))(checked)).toBe("unknown");
    expect(await liveCheckWith(async () => ({ ok: false, reason: "no_adview_http_200" }))(checked)).toBe("gone");
    expect(await liveCheckWith(async () => { throw new Error("HTTP_404"); })(checked)).toBe("gone");
    expect(await liveCheckWith(async () => { throw new Error("RATE_LIMITED"); })(checked)).toBe("unknown");
    expect(await liveCheckWith(async () => page)(checked)).toBe("ok");
    expect(await liveCheckWith(async () => ({ ...page, listing: { ...page.listing, price: 45000 } }))(checked)).toBe("changed");
  });
});

describe("card buttons", () => {
  const base = {
    id: 7, offer_type: "Vând", property_kind: "apartment", kind_group: "apartments", zone: "Botanica", rooms: 2, m2: 50,
    price: 50000, price_per_m2: 1000, floor: 3, total_floors: 9, land_area: null, link: "https://999.md/ro/1", images: null,
    active: true, verdict: "fair", sim_median: 1000, sim_diff_pct: 0, sim_n: 20, sim_scope: "zone", days: 10,
    repost_count: 0, drops: 0, drop_total: 0, junk: false, was_copy: false, reused_photos: false,
  } as any;
  const rows = (kb: any) => kb.inline_keyboard.map((r: any[]) => r.map((b) => b.text));

  it("puts the card's own actions first, then sharing, then the original ad", () => {
    expect(rows(cardButtonsWithWatch(base, ro, "ro", false))).toEqual([
      ["♡ Urmărește", "Cât să oferi?"], ["Trimite cuiva", "Analiza completă"], ["Anunțul original"],
    ]);
    expect(rows(cardButtonsWithWatch({ ...base, estimate: true }, ro, "ro", false))).toEqual([["Trimite cuiva"], ["Anunțul original"]]);
    expect(rows(cardButtonsWithWatch({ ...base, offer_type: "De închiriat pe zi" }, ro, "ro", true))[0]).toEqual(["♥ Urmărit"]);
  });

  it("lists followed flats without empty button rows, and the empty list without buttons", () => {
    expect(watchesScreen([], ro, "ro").kb).toBeUndefined();
    for (const n of [1, 2]) {
      const list = Array.from({ length: n }, (_, i) => ({ ...base, id: i + 1, price_at_watch: 50000 }));
      expect(rows(watchesScreen(list, ro, "ro").kb)).toEqual(list.map((_, i) => [`${i + 1}`, `Scoate ${i + 1}`]));
    }
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("watching an apartment", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user, tg_event, tg_watch RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  const HERE = { lat: 46.98, lon: 28.87 };
  let ext = 20_000_000;
  const ad = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, ...HERE, id_extern: String(ext++), first_date: "2026-11-01", ...r });
  const refresh = () => pool.query("SELECT refresh_listing_card()");
  const extOf = async (id: number) => (await pool.query("SELECT id_extern FROM listing WHERE id = $1", [id])).rows[0].id_extern;
  const setPrice = (id: number, price: number) => pool.query("UPDATE listing SET price = $2 WHERE id = $1", [id, price]);
  const buttons = (p: any) => p.reply_markup.inline_keyboard.flat().map((x: any) => [x.text, x.callback_data ?? x.url]);
  const watches = async () => (await pool.query("SELECT chat_id::int, listing_id, last_notified_price::float AS last FROM tg_watch ORDER BY 1, 2")).rows;

  /** One person (chat 42) following a 50 000 € flat. */
  const following = async (r: Partial<SeedRow> = {}) => {
    const id = await ad({ price: 50000, floor: 3, total_floors: 9, ...r });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say(`https://999.md/ro/${await extOf(id)}`);
    await b.press(`f:+:${id}`);
    return { id, b };
  };

  const nightly = async (verify: Check | Verify = "ok", blocked: number[] = [], failing: number[] = []) => {
    const calls: Call[] = [];
    const api = new Api("123:test");
    fakeApi({ api }, calls, blocked, failing);
    const sum = await checkWatches(pool, api, typeof verify === "function" ? verify : async () => verify);
    return { sum, sent: calls.filter((c) => c.method === "sendMessage").map((c) => c.payload) };
  };

  it("follows from the card, shows it under Urmărite, and unfollows", async () => {
    const id = await ad({ price: 50000 });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say(`https://999.md/ro/${await extOf(id)}`);
    expect(buttons(b.last()).at(0)).toEqual(["♡ Urmărește", `f:+:${id}`]);

    await b.press(`f:+:${id}`);
    const edit = b.calls.filter((c) => c.method === "editMessageReplyMarkup").at(-1)!.payload;
    expect(buttons(edit).at(0)).toEqual(["♥ Urmărit", `f:-:${id}`]);
    expect(b.calls.filter((c) => c.method === "answerCallbackQuery").at(-1)!.payload.text).toBe(ro.watch.addedToast);
    expect(await watches()).toEqual([{ chat_id: 42, listing_id: id, last: 50000 }]);

    await b.say(`https://999.md/ro/${await extOf(id)}`); // the card again: already followed
    expect(buttons(b.last()).at(0)).toEqual(["♥ Urmărit", `f:-:${id}`]);

    await setPrice(id, 48000);
    await refresh();
    await b.say("Urmărite");
    expect(b.last().text).toContain(`1. <a href="https://rent-radar-front.vercel.app/anunt/${id}">Apartament cu 2 camere, Botanica</a> – 48 000 € (−2 000 € de când urmărești)`);
    expect(buttons(b.last())).toEqual([["1", `o:${id}`], ["Scoate 1", `f:x:${id}`]]);

    await b.press(`f:x:${id}`);
    expect(b.last().text).toBe(ro.watch.empty);
    expect(await watches()).toEqual([]);
    const ev = await pool.query("SELECT kind FROM tg_event WHERE kind LIKE 'watch%' ORDER BY id");
    expect(ev.rows.map((r) => r.kind)).toEqual(["watch_add", "watch_remove"]);
  });

  it(`stops at ${MAX_WATCHES} apartments`, async () => {
    const ids: number[] = [];
    for (let i = 0; i <= MAX_WATCHES; i++) ids.push(await ad({ price: 50000 + i }));
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say("/start");
    for (const id of ids) await b.press(`f:+:${id}`);
    expect((await watches()).length).toBe(MAX_WATCHES);
    const last = b.calls.filter((c) => c.method === "answerCallbackQuery").at(-1)!.payload;
    expect(last).toMatchObject({ text: ro.watch.limit, show_alert: true });
  });

  it("tells about a real price drop once, with the card, and ignores typos", async () => {
    const { id } = await following();
    await setPrice(id, 47000);
    await refresh();
    let n = await nightly();
    expect(n.sent).toHaveLength(1);
    expect(n.sent[0].text).toMatch(/^<b>S-a ieftinit apartamentul urmărit: 50 000 € → 47 000 € \(−3 000 €\)<\/b>\n\n<b>Apartament cu 2 camere/);
    expect(n.sent[0].chat_id).toBe(42);
    expect(buttons(n.sent[0]).at(0)).toEqual(["♥ Urmărit", `f:-:${id}`]);
    expect((await nightly()).sent).toHaveLength(0); // told already

    await setPrice(id, 4700); // a missing zero
    await refresh();
    expect((await nightly()).sent).toHaveLength(0);
    expect((await watches())[0].last).toBe(47000);
  });

  it("measures a drop from the higher price after a rise", async () => {
    const { id } = await following();
    await setPrice(id, 52000);
    await refresh();
    expect((await nightly()).sent).toHaveLength(0);
    await setPrice(id, 51000);
    await refresh();
    const n = await nightly();
    expect(n.sent[0].text).toContain("52 000 € → 51 000 € (−1 000 €)");
  });

  it("says when the apartment is gone, only when 999.md confirms it", async () => {
    const { id } = await following();
    await pool.query("UPDATE listing SET active = false WHERE id = $1", [id]);
    await refresh();
    expect((await nightly("unknown")).sent).toHaveLength(0);
    expect((await nightly("ok")).sent).toHaveLength(0); // still online, our data is behind
    expect(await watches()).toHaveLength(1);
    const n = await nightly("gone");
    expect(n.sent[0].text).toBe(`${ro.watch.gone}\nhttps://999.md/ro/${await extOf(id)}`);
    expect(await watches()).toEqual([]);
    expect(n.sum).toMatchObject({ gone: 1 });
  });

  it("follows the flat into a new copy when the first ad goes away", async () => {
    const { id } = await following();
    await pool.query("UPDATE listing SET active = false WHERE id = $1", [id]);
    const copy = await ad({ price: 49000, floor: 3, total_floors: 9 }); // same flat, posted again, cheaper
    await refresh();
    const n = await nightly("gone");
    expect(await watches()).toEqual([{ chat_id: 42, listing_id: copy, last: 49000 }]);
    expect(n.sent).toHaveLength(1);
    expect(n.sent[0].text).toContain("50 000 € → 49 000 €");
    expect(n.sum).toMatchObject({ moved: 1, dropped: 1, gone: 0 });
  });

  it("marks people who blocked the bot and stops writing to them", async () => {
    const { id } = await following();
    await setPrice(id, 47000);
    await refresh();
    const n = await nightly("ok", [42]);
    expect(n.sum.blocked).toBe(1);
    expect((await pool.query("SELECT active FROM tg_user WHERE chat_id = 42")).rows[0].active).toBe(false);
    expect((await nightly()).sum.checked).toBe(0);
  });

  /** Chats 41, 42 and 43 each following their own 50 000 € flat. */
  const threeFollowing = async () => {
    const ids: number[] = [];
    for (const chat of [41, 42, 43]) {
      const id = await ad({ price: 50000, floor: chat - 30, total_floors: 20 });
      await refresh();
      const b = await botHarness(pool, { id: chat });
      await b.say(`https://999.md/ro/${await extOf(id)}`);
      await b.press(`f:+:${id}`);
      ids.push(id);
    }
    return ids;
  };

  it("keeps telling the others when one message fails, and retries that one the next night", async () => {
    const ids = await threeFollowing();
    for (const id of ids) await setPrice(id, 47000);
    await refresh();
    const n = await nightly("ok", [], [42]);
    expect(n.sent.map((p) => p.chat_id)).toEqual([41, 42, 43]); // 42 was tried, and failed
    expect(n.sum).toMatchObject({ checked: 3, dropped: 2, failed: 1 });
    expect(await watches()).toEqual([
      { chat_id: 41, listing_id: ids[0], last: 47000 },
      { chat_id: 42, listing_id: ids[1], last: 50000 },
      { chat_id: 43, listing_id: ids[2], last: 47000 },
    ]);
    expect((await pool.query("SELECT active FROM tg_user WHERE chat_id = 42")).rows[0].active).toBe(true);
    const again = await nightly();
    expect(again.sent.map((p) => p.chat_id)).toEqual([42]);
    expect(again.sum).toMatchObject({ dropped: 1, failed: 0 });
  });

  it("keeps a gone flat's watch when the message fails", async () => {
    const { id } = await following();
    await pool.query("UPDATE listing SET active = false WHERE id = $1", [id]);
    await refresh();
    const n = await nightly("gone", [], [42]);
    expect(n.sum).toMatchObject({ gone: 0, failed: 1 });
    expect(await watches()).toHaveLength(1);
    expect((await pool.query("SELECT count(*)::int n FROM tg_event WHERE kind = 'watch_notify'")).rows[0].n).toBe(0);
  });

  it("goes on with the other watches when checking one throws", async () => {
    const ids = await threeFollowing();
    await pool.query("UPDATE listing SET active = false WHERE id = $1", [ids[0]]);
    for (const id of ids.slice(1)) await setPrice(id, 47000);
    await refresh();
    const n = await nightly(async () => { throw new Error("boom"); });
    expect(n.sent.map((p) => p.chat_id)).toEqual([42, 43]);
    expect(n.sum).toMatchObject({ checked: 3, dropped: 2, failed: 1 });
  });

  it("keeps the watch, quietly, when the ad's page can't be read", async () => {
    const { id } = await following();
    await pool.query("UPDATE listing SET active = false WHERE id = $1", [id]);
    await refresh();
    const n = await nightly(parseError);
    expect(n.sent).toHaveLength(0);
    expect(await watches()).toHaveLength(1);
    expect(n.sum).toMatchObject({ gone: 0, failed: 0 });
  });
});
