// Bot v2, phase 2: "Verifică un preț" for ads in the database, warning signals, sharing.
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { addDrop, seed, type SeedRow } from "./helpers/seed.js";
import { botHarness } from "./helpers/telegram.js";
import { LIVE_CHECKS_PER_HOUR } from "../src/telegram/bot.js";
import { adIdFromText } from "../src/telegram/link.js";
import { signalsOf, warningLines, type SignalInput } from "../src/telegram/signals.js";
import { cardButtons, cardText, cheaperSimilar, findCard } from "../src/telegram/card.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";
import type { Scrape } from "../src/telegram/estimate.js";
import type { Listing } from "../src/types/listing.js";

describe("999.md links", () => {
  it("finds the ad id wherever the link is", () => {
    expect(adIdFromText("999.md/ro/12345678")).toBe("12345678");
    expect(adIdFromText("https://999.md/ru/87654321")).toBe("87654321");
    expect(adIdFromText("uite: https://m.999.md/ru/12345678?utm=x pls")).toBe("12345678");
    expect(adIdFromText("https://www.999.md/ro/12345678#photos")).toBe("12345678");
  });

  it("refuses links that aren't an ad, and other sites", () => {
    for (const bad of [
      "https://999.md/ro/list/real-estate/apartments-and-rooms",
      "https://evil.com/999.md/ro/12345678",
      "https://999.md.evil.com/ro/12345678",
      "12345678",
      "salut",
    ]) expect(adIdFromText(bad), bad).toBeNull();
  });
});

const sig = (r: Partial<SignalInput>): SignalInput => ({
  offer_type: "De închiriat lunar", verdict: "under", sim_median: 500, sim_n: 20, sim_diff_pct: -20, days: 10, junk: false, ...r,
});

describe("warning signals", () => {
  it("flags prices more than half under similar flats, and junk prices, as suspicious", () => {
    expect(signalsOf(sig({ verdict: null, sim_diff_pct: -60 }))).toEqual(["suspicious_cheap"]);
    expect(signalsOf(sig({ verdict: null, sim_median: null, sim_n: null, sim_diff_pct: null, junk: true }))).toEqual(["suspicious_cheap"]);
    // Few matches: no verdict, but not suspicious either.
    expect(signalsOf(sig({ verdict: null, sim_n: 3, sim_diff_pct: -60 }))).toEqual([]);
  });

  it("flags new rents far under similar flats", () => {
    expect(signalsOf(sig({ sim_diff_pct: -30, days: 3 }))).toEqual(["cheap_new"]);
    expect(signalsOf(sig({ sim_diff_pct: -29, days: 0 }))).toEqual([]);
    expect(signalsOf(sig({ sim_diff_pct: -40, days: 4 }))).toEqual([]);
    expect(signalsOf(sig({ offer_type: "Vând", sim_diff_pct: -40, days: 0 }))).toEqual([]);
  });

  it("counts an ad we only checked live as new", () => {
    expect(signalsOf(sig({ sim_diff_pct: -35, days: null, estimate: true }))).toEqual(["cheap_new"]);
    expect(signalsOf(sig({ sim_diff_pct: -35, days: null }))).toEqual([]);
    expect(signalsOf(sig({ sim_diff_pct: -35, days: 10 }))).toEqual([]);
    expect(signalsOf(sig({ offer_type: "Vând", sim_diff_pct: -35, days: null, estimate: true }))).toEqual([]);
  });

  it("orders signals by how serious they are", () => {
    expect(signalsOf(sig({ sim_diff_pct: -35, days: 1, reused_photos: true }))).toEqual(["reused_photos", "cheap_new"]);
  });

  it("always ends rent cards with the advance line, never sale cards", () => {
    expect(warningLines(sig({}), ro)).toEqual(["Nu plăti niciodată avans înainte de vizionare."]);
    expect(warningLines(sig({ sim_diff_pct: -35, days: 1 }), ru)).toEqual([
      "⚠ Новое объявление и намного дешевле похожих: проверь внимательно.",
      "Никогда не плати аванс до просмотра.",
    ]);
    expect(warningLines(sig({ offer_type: "Vând" }), ro)).toEqual([]);
  });

  it("has the spec's text for too many live checks", () => {
    expect(ro.check.tooMany).toBe("Ai verificat multe anunțuri noi în ultima oră. Mai încearcă puțin mai târziu.");
    expect(ru.check.tooMany).toBe("Слишком много проверок новых объявлений за последний час. Попробуй чуть позже.");
  });

  it("uses the spec's wording", () => {
    expect(ro.signals.suspicious_cheap).toBe("Preț suspect de mic: de obicei e o greșeală sau o momeală.");
    expect(ru.signals.suspicious_cheap).toBe("Подозрительно низкая цена: обычно это ошибка или приманка.");
    expect(ro.signals.reused_photos).toBe("Pozele apar și în alt anunț.");
    expect(ru.signals.noAdvance).toBe("Никогда не плати аванс до просмотра.");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("price check with the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE listing, price_history, tg_user, tg_event RESTART IDENTITY CASCADE");
  });
  afterAll(() => pool.end());

  const HERE = { lat: 46.98, lon: 28.87 };
  let ext = 10_000_000;
  const ad = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, ...HERE, id_extern: String(ext++), first_date: "2026-11-01", ...r });
  /** 9 flats at 1 000 €/m² in Botanica. */
  const market = async () => {
    for (let i = 0; i < 9; i++) await ad({ price: 50000 });
  };
  const refresh = () => pool.query("SELECT refresh_listing_card()");
  const tenDaysAgo = () => new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const extOf = async (id: number) => (await pool.query("SELECT id_extern FROM listing WHERE id = $1", [id])).rows[0].id_extern;
  const text = async (id: number, lang: "ro" | "ru" = "ro") => {
    const card = (await findCard(pool, await extOf(id)))!;
    return cardText(card, await cheaperSimilar(pool, card), lang === "ro" ? ro : ru, lang);
  };

  it("shows the verdict, the typical price, the time on the market and real price drops", async () => {
    await market();
    const id = await ad({ price: 40000, floor: 4, total_floors: 9 });
    await addDrop(pool, id, 45000, 42000, "2026-11-10");
    await addDrop(pool, id, 42000, 40000, "2026-11-20");
    await addDrop(pool, id, 400000, 40000, "2026-11-21"); // typo fix, not a drop
    await refresh();
    const t = await text(id);
    expect(t).toContain("<b>Apartament cu 2 camere, Botanica</b>\n50 m² · etaj 4/9\n<b>40 000 € · 800 €/m²</b>");
    expect(t).toContain("<b>🟢 Preț bun: cu 20% mai ieftin decât apartamentele asemănătoare</b>\nPrețul obișnuit: 1 000 €/m² (9 anunțuri din aceeași zonă)");
    expect(t).toMatch(/• Pe piață de \d+ de zile · ieftinit de 2 ori \(−5 000 €\)/);
    expect(t).not.toContain("avans"); // a sale
    const ru_ = await text(id, "ru");
    expect(ru_).toContain("Хорошая цена: на 20% дешевле похожих квартир");
    expect(ru_).toContain("(9 объявлений в том же районе)");
  });

  it("answers a copy with the apartment's own card", async () => {
    await market();
    const first = await ad({ price: 48000, floor: 3, first_date: "2026-10-01" });
    const copy = await ad({ price: 48000, floor: 3 });
    await refresh();
    const card = (await findCard(pool, await extOf(copy)))!;
    expect(card).toMatchObject({ id: first, was_copy: true, repost_count: 1 });
    const t = cardText(card, [], ro, "ro");
    expect(t).toContain("Apartamentul a mai fost postat. Îți arăt primul anunț.");
    expect(t).toContain("• Același apartament e postat de 2 ori");
  });

  it("says when there aren't enough similar flats", async () => {
    const id = await ad({ price: 50000 });
    await refresh();
    expect(await text(id)).toContain("Nu sunt destule anunțuri asemănătoare ca să compar prețul.");
  });

  it("calls a price far under similar flats suspicious instead of a deal", async () => {
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500 });
    const bait = await ad({ offer: "De închiriat lunar", price: 200 }); // 60% under
    const junk = await ad({ price: 15000 }); // 300 €/m²: under the junk floor for sales
    await refresh();
    const t = await text(bait);
    expect(t).toContain("⚠ Preț suspect de mic: de obicei e o greșeală sau o momeală.\nNu plăti niciodată avans înainte de vizionare.");
    expect(t).not.toContain("Preț bun");
    expect(t).not.toContain("Nu sunt destule");
    expect(await text(junk)).toContain("⚠ Preț suspect de mic");
  });

  it("fills alternatives closest first: 3–15% cheaper, then 15–30%, then more", async () => {
    await market();
    const target = await ad({ price: 50000 });
    const close = await ad({ price: 47000 }); // −6%
    const best = await ad({ price: 43000 }); // −14%
    await ad({ price: 49000 }); // −2%: not worth it
    const next = await ad({ price: 40000 }); // −20%: shown because the closer tier has only 2
    await ad({ price: 36000 }); // −28%: further away than −20%
    await ad({ price: 20000 }); // junk: never compared
    await refresh();
    const card = (await findCard(pool, await extOf(target)))!;
    // Past 15%, the closest first: −20% before −28%.
    expect((await cheaperSimilar(pool, card)).map((x) => [x.id, x.vs_pct])).toEqual([[best, -14], [close, -6], [next, -20]]);
    const t = await text(target);
    expect(t).toContain(`Asemănătoare și mai ieftine decât acesta:\n1. <a href="https://rent-radar-front.vercel.app/anunt/${best}">`);
    // The difference in money: €/m² for sales (the card's flat is 1 000 €/m²).
    expect(t).toContain("43 000 € · 860 €/m² (cu 140 €/m² mai ieftin)");
  });

  it("warns when a rent's photos are in an unrelated ad, not in a copy of the same flat", async () => {
    const rent = (r: Partial<SeedRow>) => ad({ offer: "De închiriat lunar", price: 500, ...r });
    const reused = async (id: number) => (await findCard(pool, await extOf(id)))!.reused_photos;
    const a = await rent({ images: ["p1.jpg", "p2.jpg"], floor: 2 });
    const copyOfA = await rent({ images: ["p1.jpg"], floor: 2 }); // same flat: a copy
    const b = await rent({ images: ["p3.jpg"] });
    const elsewhere = await rent({ images: ["p3.jpg"], zone: "Centru" }); // b's photos in another zone
    const c = await rent({ images: ["p4.jpg"], price: 600 });
    const bait = await rent({ images: ["p4.jpg"], price: 450 }); // 25% cheaper than c, same zone
    const d = await rent({ images: ["p5.jpg"], price: 500 });
    await rent({ images: ["p5.jpg"], price: 480 }); // same zone, 4% cheaper: same flat relisted
    const e = await rent({ images: ["p6.jpg"] });
    await rent({ images: ["p6.jpg"], zone: "Centru", active: false }); // gone
    const sale = await ad({ price: 50000, images: ["p7.jpg"] });
    await ad({ price: 50000, images: ["p7.jpg"], zone: "Centru" }); // sales: never
    await refresh();
    expect(await reused(a)).toBe(false);
    expect(await reused(copyOfA)).toBe(false);
    expect([await reused(b), await reused(elsewhere)]).toEqual([true, true]);
    expect([await reused(c), await reused(bait)]).toEqual([false, true]);
    expect(await reused(d)).toBe(false);
    expect(await reused(e)).toBe(false);
    expect(await reused(sale)).toBe(false);
    expect(await text(bait)).toContain("⚠ Pozele apar și în alt anunț.");
  });

  it("has share, full analysis and original-ad buttons", async () => {
    await market();
    const id = await ad({ price: 40000 });
    await refresh();
    const card = (await findCard(pool, await extOf(id)))!;
    const rows = cardButtons(card, ro, "ro").inline_keyboard.map((r) => r.map((b: any) => [b.text, b.url]));
    expect(rows[0]![0]![0]).toBe("Trimite cuiva");
    expect(decodeURIComponent(rows[0]![0]![1])).toContain(`url=https://rent-radar-front.vercel.app/anunt/${id}&text=Apartament cu 2 camere, Botanica · Preț bun`);
    expect(rows[0]![1]).toEqual(["Analiza completă", `https://rent-radar-front.vercel.app/anunt/${id}`]);
    expect(rows[1]![0]![0]).toBe("Anunțul original");
  });

  it("answers a pasted link with the card and records the check", async () => {
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500 });
    const id = await ad({ offer: "De închiriat lunar", price: 340, first_date: new Date().toISOString().slice(0, 10) });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say(`uite asta: https://999.md/ro/${await extOf(id)}?x=1`);
    const p = b.last();
    expect(p.text).toContain("Preț bun: cu 32% mai ieftin");
    expect(p.text).toContain("⚠ Anunț nou și mult mai ieftin");
    expect(p.parse_mode).toBe("HTML");
    expect(p.link_preview_options).toEqual({ is_disabled: true }); // no photo seeded
    const ev = await pool.query("SELECT kind, payload FROM tg_event WHERE kind IN ('check','warning_shown') ORDER BY id");
    expect(ev.rows).toEqual([
      { kind: "check", payload: { in_db: true, verdict: "under", warnings: ["cheap_new"] } },
      { kind: "warning_shown", payload: { signals: ["cheap_new"] } },
    ]);
  });

  it("shows an example card to people who don't have a link yet", async () => {
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500 });
    const deal = await ad({ offer: "De închiriat lunar", price: 380 }); // −24%: the example is a real deal
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say("Verifică un preț");
    expect(b.last().text).toBe(ro.check.askLink);
    expect(b.last().reply_markup.inline_keyboard).toEqual([[{ text: ro.check.example, callback_data: "ex" }]]);
    await b.press("ex");
    expect(b.last().text).toMatch(new RegExp(`^<i>${ro.check.exampleNote}</i>\n\n<b>Apartament cu 2 camere, Botanica</b>`));
    expect(b.last().text).toContain("🟢 Preț bun");
    expect(b.last().reply_markup.inline_keyboard[0][0].callback_data).toBe(`f:+:${deal}`);
    const ev = await pool.query("SELECT payload FROM tg_event WHERE kind = 'example'");
    expect(ev.rows).toEqual([{ payload: { id: deal } }]);
  });

  it("asks for a link, refuses other links, and says when an ad is gone", async () => {
    const gone: Scrape = async () => { throw new Error("HTTP_404"); };
    const b = await botHarness(pool, { id: 42 }, { scrape: gone });
    await b.say("Verifică un preț");
    expect(b.last().text).toBe(ro.check.askLink);
    await b.say("https://999.md/ro/list/real-estate");
    expect(b.last().text).toBe(ro.check.badLink);
    await b.say("/verifica https://999.md/ro/99999999");
    expect(b.sent().at(-2)!.payload.text).toBe(ro.check.checking);
    expect(b.sent().at(-1)!.method).toBe("editMessageText");
    expect(b.last().text).toBe(ro.check.gone);
    const ev = await pool.query("SELECT payload FROM tg_event WHERE kind = 'check'");
    expect(ev.rows).toEqual([{ payload: { in_db: false, outcome: "gone", verdict: null, warnings: [] } }]);
  });

  /** An ad as 999.md would give it, for the live check. */
  const live = (l: Partial<Listing>): Scrape => async () => ({
    ok: true,
    listing: {
      id_extern: "77777777", offer_type: "Vând", title: "x", price: 40000, price_original: 40000, currency: "EUR",
      zone: "Botanica", city: "Chișinău", street: "", houseNumber: "", m2: 50, rooms: 2, floor: 4, land_area: null,
      levels: null, housing_type: "Secundar", property_kind: "apartment", images: [], lat: HERE.lat, lon: HERE.lon,
      total_floors: 9, posted_at: null, ...l,
    } as Listing,
  });

  it("checks an ad we don't have yet live, with the site's rules", async () => {
    await market();
    await refresh();
    const b = await botHarness(pool, { id: 42 }, { scrape: live({ images: ["new.jpg"] }) });
    await b.say("https://999.md/ro/77777777");
    const p = b.last();
    expect(b.sent().at(-1)!.method).toBe("editMessageText");
    expect(p.text).toContain("<b>Apartament cu 2 camere, Botanica</b>\n50 m² · etaj 4/9\n<b>40 000 € · 800 €/m²</b>\n<i>Estimare: anunțul e nou și nu e încă în baza noastră.</i>");
    expect(p.text).toContain("Preț bun: cu 20% mai ieftin decât apartamentele asemănătoare</b>\nPrețul obișnuit: 1 000 €/m² (9 anunțuri din aceeași zonă)");
    expect(p.text).not.toContain("Pe piață");
    const buttons = p.reply_markup.inline_keyboard.flat().map((x: any) => x.text);
    expect(buttons).toEqual(["Trimite cuiva", "Anunțul original"]);
    expect(p.link_preview_options.url).toContain("new.jpg");
    const ev = await pool.query("SELECT payload FROM tg_event WHERE kind = 'check'");
    expect(ev.rows).toEqual([{ payload: { in_db: false, verdict: "under", warnings: [] } }]);
  });

  it("warns about a live-checked rent far under similar flats, but not an older one from the database", async () => {
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500 });
    const old = await ad({ offer: "De închiriat lunar", price: 325, first_date: tenDaysAgo() });
    await refresh();
    const b = await botHarness(pool, { id: 42 }, { scrape: live({ offer_type: "De închiriat lunar", price: 325, price_original: 325 }) });
    await b.say("https://999.md/ro/77777777");
    expect(b.last().text).toContain(`⚠ ${ro.signals.cheap_new}`);
    expect(b.last().text).not.toContain("Pe piață");
    await b.say(`https://999.md/ro/${await extOf(old)}`);
    expect(b.last().text).toContain("Preț bun");
    expect(b.last().text).not.toContain(ro.signals.cheap_new);
    const ev = await pool.query("SELECT payload->'warnings' AS w FROM tg_event WHERE kind = 'check' ORDER BY id");
    expect(ev.rows.map((r) => r.w)).toEqual([["cheap_new"], []]);
  });

  it("gives the same numbers as the nightly comparison", async () => {
    await market();
    const id = await ad({ price: 56000, floor: 7 });
    await refresh();
    const c = (await pool.query("SELECT sim_n, sim_scope, sim_median::float m, sim_diff_pct::float d, verdict FROM listing_card WHERE id = $1", [id])).rows[0];
    const e = (await pool.query(
      `SELECT n, scope, median::float m, diff_pct::float d, verdict FROM similar_estimate('Vând','apartment',2,50,56000,'Secundar','Chișinău','Botanica',$1,$2,$3)`,
      [HERE.lat, HERE.lon, id])).rows[0];
    expect(e).toEqual({ n: c.sim_n, scope: c.sim_scope, m: c.m, d: c.d, verdict: c.verdict });
  });

  it("says when a live ad is outside Chișinău, suspicious, or can't be opened", async () => {
    await market();
    await refresh();
    let b = await botHarness(pool, { id: 42 }, { scrape: live({ city: "Bălți" }) });
    await b.say("https://999.md/ro/77777777");
    expect(b.last().text).toBe(ro.check.notCovered);
    b = await botHarness(pool, { id: 42 }, { scrape: live({ price: 15000 }) });
    await b.say("https://999.md/ro/77777777");
    expect(b.last().text).toContain("⚠ Preț suspect de mic");
    b = await botHarness(pool, { id: 42 }, { scrape: async () => { throw new Error("RATE_LIMITED"); } });
    await b.say("https://999.md/ro/77777777");
    expect(b.last().text).toBe(ro.check.unavailable);
  });

  it("shows the cover photo above the card", async () => {
    await market();
    const id = await ad({ price: 40000, images: ["abc123.jpg"] });
    await refresh();
    const b = await botHarness(pool, { id: 42 });
    await b.say(`https://999.md/ro/${await extOf(id)}`);
    expect(b.last().link_preview_options).toEqual({
      url: "https://i.simpalsmedia.com/999.md/BoardImages/900x900/abc123.jpg", prefer_large_media: true, show_above_text: true,
    });
  });

  describe("live check limit", () => {
    const env = { ...process.env };
    afterEach(() => { process.env = { ...env }; });

    /** n live checks by chat 42, `ago` long ago (a Postgres interval). */
    const liveChecks = (n: number, ago = "5 minutes") =>
      pool.query(
        `INSERT INTO tg_event (chat_id, kind, payload, created_at)
         SELECT 42, 'check', '{"in_db": false, "verdict": null, "warnings": []}', now() - $2::interval FROM generate_series(1, $1)`,
        [n, ago],
      );
    /** A live page, counting how often it was read. */
    const counted = () => {
      const read = { n: 0 };
      const scrape: Scrape = async (link) => { read.n++; return live({})(link); };
      return { read, scrape };
    };

    it(`stops at ${LIVE_CHECKS_PER_HOUR} new ads an hour, but never for ads we have`, async () => {
      await market();
      const id = await ad({ price: 40000 });
      await refresh();
      await liveChecks(LIVE_CHECKS_PER_HOUR);
      await pool.query(
        `INSERT INTO tg_event (chat_id, kind, payload) SELECT 42, 'check', '{"in_db": true}' FROM generate_series(1, 30)`);
      const { read, scrape } = counted();
      const b = await botHarness(pool, { id: 42 }, { scrape });
      await b.say("https://999.md/ro/77777777");
      expect(b.last().text).toBe(ro.check.tooMany);
      expect(b.last().reply_markup.keyboard).toBeDefined(); // with the menu
      expect(read.n).toBe(0);
      await b.say(`https://999.md/ro/${await extOf(id)}`);
      expect(b.last().text).toContain("Preț bun");
      // Another person isn't limited by chat 42's checks.
      const other = await botHarness(pool, { id: 43 }, { scrape });
      await other.say("https://999.md/ro/77777777");
      expect(other.last().text).toContain("Estimare");
      expect(read.n).toBe(1);
    });

    it("counts only the last hour", async () => {
      await market();
      await refresh();
      await liveChecks(LIVE_CHECKS_PER_HOUR - 1);
      await liveChecks(5, "61 minutes");
      const { read, scrape } = counted();
      const b = await botHarness(pool, { id: 42 }, { scrape });
      await b.say("https://999.md/ro/77777777");
      expect(read.n).toBe(1);
      await b.say("https://999.md/ro/77777777"); // that was the 20th
      expect(b.last().text).toBe(ro.check.tooMany);
      expect(read.n).toBe(1);
    });

    it("doesn't limit the owner", async () => {
      process.env.ADMIN_CHAT_ID = "42";
      await market();
      await refresh();
      await liveChecks(LIVE_CHECKS_PER_HOUR + 5);
      const { read, scrape } = counted();
      const b = await botHarness(pool, { id: 42 }, { scrape });
      await b.say("https://999.md/ro/77777777");
      expect(read.n).toBe(1);
    });
  });
});
