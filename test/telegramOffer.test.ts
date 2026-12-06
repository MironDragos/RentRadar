// Bot v2, phase 7: "Cât să oferi?".
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { addDrop, seed, type SeedRow } from "./helpers/seed.js";
import { botHarness } from "./helpers/telegram.js";
import { cardText, marketTime, type CardRow } from "../src/telegram/card.js";
import { dealLine } from "../src/telegram/search.js";
import { watchedLine } from "../src/telegram/watch.js";
import { offerAllowed, offerRange, offerText } from "../src/telegram/offer.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";

const card = (r: Partial<CardRow>): CardRow => ({
  id: 7, offer_type: "De închiriat lunar", property_kind: "apartment", kind_group: "apartments", zone: "Botanica",
  rooms: 2, m2: 50, price: 450, price_per_m2: 9, floor: 3, total_floors: 9, land_area: null,
  link: "https://999.md/ro/12345678", images: null, active: true, verdict: "fair", sim_median: 450, sim_diff_pct: 0,
  sim_n: 40, sim_scope: "zone", days: 10, repost_count: 0, drops: 0, drop_total: 0, junk: false, was_copy: false,
  reused_photos: false, ...r,
});

describe("offer range", () => {
  it("follows the spec per verdict, rounded to 10 € (rent) or 500 € (sale)", () => {
    expect(offerRange(card({ verdict: "over", price: 520, sim_median: 450 }))).toEqual({ low: 440, high: 450, median: 450, note: "over" });
    expect(offerRange(card({ verdict: "fair", price: 450 }))).toEqual({ low: 420, high: 440, median: 450, note: "fair" });
    expect(offerRange(card({ verdict: "fair", price: 450, days: 61 }))).toMatchObject({ low: 410, high: 440, note: "fairLong" });
    expect(offerRange(card({ verdict: "fair", price: 450, days: 60 }))).toMatchObject({ note: "fair" });
    expect(offerRange(card({ verdict: "under", price: 380, sim_median: 450 }))).toEqual({ low: 370, high: 380, median: 450, note: "under" });
    // Sale: median price = €/m² median × m².
    expect(offerRange(card({ offer_type: "Vând", verdict: "over", price: 90000, m2: 60, sim_median: 1300 })))
      .toEqual({ low: 75500, high: 78000, median: 78000, note: "over" });
    expect(offerRange(card({ offer_type: "Vând", verdict: "fair", price: 77777, m2: 60, sim_median: 1300 })))
      .toMatchObject({ low: 72500, high: 75500 });
  });

  it("is only for monthly rent and sales with a verdict and no serious signal", () => {
    expect(offerAllowed(card({}))).toBe(true);
    expect(offerAllowed(card({ offer_type: "Vând" }))).toBe(true);
    expect(offerAllowed(card({ offer_type: "De închiriat pe zi" }))).toBe(false);
    expect(offerAllowed(card({ verdict: null }))).toBe(false);
    expect(offerAllowed(card({ reused_photos: true }))).toBe(false);
    expect(offerAllowed(card({ verdict: null, sim_diff_pct: -60 }))).toBe(false); // suspiciously cheap
    expect(offerAllowed(card({ junk: true }))).toBe(false);
    expect(offerAllowed(card({ estimate: true }))).toBe(false);
    expect(offerAllowed(card({ active: false }))).toBe(false);
    // "New and very cheap" still gets it: the advice there is not to haggle.
    expect(offerAllowed(card({ verdict: "under", sim_diff_pct: -35, days: 1 }))).toBe(true);
  });
});

describe("offer text", () => {
  it("gives the range, the reasons and a message asking for a viewing", () => {
    const t = offerText(card({ days: 45, drops: 1, drop_total: 30 }), ro, "ro")!;
    expect(t).toBe(
      "<b>Cât să oferi: 420 €/lună – 440 €/lună</b>\n\n" +
      ro.offer.note.fair + "\n\n" +
      "De ce:\n• Prețul cerut: 450 €/lună\n• Pe piață de 45 de zile\n• Ieftinit o dată (−30 €)\n• Prețul obișnuit al celor asemănătoare din zonă: 450 €/lună\n\n" +
      ro.offer.msgIntro + "\n<code>Bună ziua! Mă interesează apartamentul: https://999.md/ro/12345678. " +
      "Văd că e pe piață de 45 de zile, iar apartamente asemănătoare din zonă sunt în jur de 450 €/lună. " +
      "Aș putea oferi 420 €/lună. Când l-aș putea vedea?</code>",
    );
  });

  it("marks the verdict with a colour", () => {
    expect(cardText(card({ verdict: "under", price: 380, sim_diff_pct: -16 }), [], ro, "ro")).toContain("<b>🟢 Preț bun: cu 16% mai ieftin");
    expect(cardText(card({ verdict: "fair" }), [], ro, "ro")).toContain("<b>🟡 Preț corect");
    expect(cardText(card({ verdict: "over", price: 520, sim_diff_pct: 16 }), [], ru, "ru")).toMatch(/<b>🔴 /);
    expect(cardText(card({ verdict: null, sim_median: null, sim_n: null, sim_scope: null }), [], ro, "ro")).not.toMatch(/🟢|🟡|🔴/);
    expect(watchedLine(1, { ...card({ verdict: "under" }), price_at_watch: 450 }, ro, "ro")).toContain("· 🟢 Preț bun");
  });

  it("writes the m² unit in the person's alphabet", () => {
    const sale = card({ offer_type: "Vând", price: 83000, m2: 46, price_per_m2: 1804, sim_median: 1901 });
    const t = cardText(sale, [{ ...sale, id: 8, m2: 44, vs_pct: -15 }], ru, "ru");
    expect(t).toContain("46 м²");
    expect(t).toContain("44 м²");
    expect(t).not.toContain("m²");
    expect(cardText(sale, [], ro, "ro")).toContain("46 m² · etaj 3/9");
    expect(dealLine(1, { ...sale, flagged: false }, ru, "ru")).not.toContain("m²");
  });

  it("says long times on the market in years", () => {
    expect(marketTime(2070, ro, "ro")).toBe("peste 5 ani");
    expect(marketTime(364, ro, "ro")).toBe("364 de zile");
    expect(marketTime(365, ro, "ro")).toBe("peste 1 an");
    expect(marketTime(8000, ro, "ro")).toBe("peste 21 de ani");
    expect(marketTime(365, ru, "ru")).toBe("больше 1 года");
    expect(marketTime(2070, ru, "ru")).toBe("больше 5 лет");
    expect(marketTime(46, ru, "ru")).toBe("46 дней");
    const old = card({ days: 2070 });
    expect(cardText(old, [], ro, "ro")).toContain("• Pe piață de peste 5 ani");
    const t = offerText(old, ro, "ro")!;
    expect(t).toContain("• Pe piață de peste 5 ani");
    expect(t).toContain("Văd că e pe piață de peste 5 ani, iar");
    expect(offerText(old, ru, "ru")).toContain("Вижу, что она на рынке уже больше 5 лет, а");
  });

  it("doesn't tell the seller their price is already low", () => {
    const msgOf = (t: string) => /<code>([^<]*)<\/code>/.exec(t)![1]!;
    const under = card({ offer_type: "Vând", verdict: "under", price: 32500, m2: 20, sim_median: 2433, days: 4 });
    const t = offerText(under, ro, "ro")!;
    expect(msgOf(t)).toBe("Bună ziua! Mă interesează apartamentul: https://999.md/ro/12345678. Aș putea oferi 31 500 €. Când l-aș putea vedea?");
    // The person still sees it; sales in both units (€/m² is what is compared).
    expect(t).toContain("• Prețul obișnuit al celor asemănătoare din zonă: 2 433 €/m² (≈ 48 500 € pentru 20 m²)");
    expect(t).toContain("• Prețul cerut: 1 625 €/m² (≈ 32 500 € pentru 20 m²)");
    expect(offerText(under, ru, "ru")).toContain("2 433 €/м² (≈ 48 500 € за 20 м²)");
    const long = offerText({ ...under, days: 40 }, ru, "ru")!;
    expect(msgOf(long)).toBe("Здравствуйте! Меня интересует квартира: https://999.md/ro/12345678. Вижу, что она на рынке уже 40 дней. Могу предложить 31 500 €. Когда можно посмотреть?");
    const house = offerText(card({ offer_type: "Vând", property_kind: "house", kind_group: "houses", rooms: null, m2: 350,
      verdict: "under", price: 485000, sim_median: 1910, days: 88 }), ro, "ro")!;
    expect(msgOf(house)).toBe("Bună ziua! Mă interesează casa: https://999.md/ro/12345678. Văd că e pe piață de 88 de zile. Aș putea oferi 470 500 €. Când aș putea s-o văd?");
    // Fair and over-priced listings still name the typical price.
    expect(msgOf(offerText(card({ verdict: "over", price: 520 }), ro, "ro")!)).toContain("sunt în jur de 450 €/lună");
  });

  it("leaves the days out under 14 days, and speaks Russian and about houses", () => {
    const t = offerText(card({ days: 13 }), ro, "ro")!;
    expect(t).toContain("<code>Bună ziua! Mă interesează apartamentul: https://999.md/ro/12345678. Apartamente asemănătoare din zonă");
    const h = offerText(card({ offer_type: "Vând", property_kind: "house", kind_group: "houses", rooms: null, m2: 120,
      price: 130000, sim_median: 1000, verdict: "fair", days: 20, sim_scope: "city" }), ru, "ru")!;
    expect(h).toContain("<b>Сколько предложить: 121 000 € – 126 000 €</b>");
    expect(h).toContain("Меня интересует дом: https://999.md/ro/12345678. Вижу, что он на рынке уже 20 дней, а похожие дома по городу стоят около 120 000 €. Могу предложить 121 000 €.");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("offer in the bot", () => {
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
  let ext = 30_000_000;
  const ad = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, ...HERE, id_extern: String(ext++), first_date: "2026-11-01", ...r });
  const buttons = (p: any) => p.reply_markup.inline_keyboard.flat().map((x: any) => [x.text, x.callback_data ?? x.url]);

  it("shows the button on a priced card and answers it with the range", async () => {
    for (let i = 0; i < 9; i++) await ad({ offer: "De închiriat lunar", price: 500 });
    const id = await ad({ offer: "De închiriat lunar", price: 560 });
    await addDrop(pool, id, 600, 560);
    const daily = await ad({ offer: "De închiriat pe zi", price: 30 });
    await pool.query("SELECT refresh_listing_card()");
    const ext_ = async (x: number) => (await pool.query("SELECT id_extern FROM listing WHERE id = $1", [x])).rows[0].id_extern;
    const b = await botHarness(pool, { id: 42 });
    await b.say(`https://999.md/ro/${await ext_(id)}`);
    expect(buttons(b.last()).at(1)).toEqual(["Cât să oferi?", `n:${id}`]);
    await b.press(`n:${id}`);
    expect(b.last().text).toContain("<b>Cât să oferi: 490 €/lună – 500 €/lună</b>");
    expect(b.last().text).toContain("• Ieftinit o dată (−40 €)");
    const ev = await pool.query("SELECT payload FROM tg_event WHERE kind = 'offer'");
    expect(ev.rows).toEqual([{ payload: { id, verdict: "over", low: 490, high: 500 } }]);

    await b.say(`https://999.md/ro/${await ext_(daily)}`);
    expect(buttons(b.last()).map((x: any) => x[0])).not.toContain("Cât să oferi?");
  });
});
