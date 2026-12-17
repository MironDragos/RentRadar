// Page growth: link-free fb:draft variants (piata, sfat), the offers post's wording,
// and the Facebook Page link everywhere we own traffic.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { DEFAULT_FB_PAGE_URL, fbPageUrl } from "../src/config/facebook.js";
import { buildGrowthDraft, hasLink } from "../src/promo/draft.js";
import {
  CHEAP_MAX, cheapNewCount, isGrowthVariant, marketText, marketWeek, round10, sectorBlock, tipOfWeek, tipText, TIPS,
  weekNumber, type Market,
} from "../src/promo/growth.js";
import { marketHtml, tipHtml } from "../src/promo/image.js";
import { checkVariant } from "../src/promo/links.js";
import type { Pick } from "../src/promo/pick.js";
import { COMMENT_CTA, FOLLOW_LINE, postText, textProblems } from "../src/promo/text.js";
import type { SectorWeek } from "../src/telegram/channelPosts.js";
import { chisinauDate } from "../src/telegram/channel.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, type SeedRow } from "./helpers/seed.js";

const sw = (zone: string, rooms: 1 | 2, now: number, prev: number | null = null, n = 30): SectorWeek =>
  ({ zone, rooms, now, nowN: n, prev, prevN: prev === null ? 0 : n });

const MARKET: Market = {
  from: "2026-12-07", to: "2026-12-13", cheapNew: 1214,
  one: [sw("Botanica", 1, 352), sw("Buiucani", 1, 381), sw("Ciocana", 1, 330)],
  two: [sw("Botanica", 2, 455), sw("Râșcani", 2, 480), sw("Centru", 2, 1004)],
};

describe("the Facebook Page link", () => {
  it("defaults to the Page, and takes only a plain facebook.com URL from env", () => {
    expect(DEFAULT_FB_PAGE_URL).toBe("https://www.facebook.com/profile.php?id=61597597971491");
    expect(fbPageUrl({} as NodeJS.ProcessEnv)).toBe(DEFAULT_FB_PAGE_URL);
    expect(fbPageUrl({ FB_PAGE_URL: " https://www.facebook.com/rentradar.md " } as any)).toBe("https://www.facebook.com/rentradar.md");
    expect(fbPageUrl({ FB_PAGE_URL: "https://evil.example/facebook.com/x" } as any)).toBe(DEFAULT_FB_PAGE_URL);
    expect(fbPageUrl({ FB_PAGE_URL: 'https://www.facebook.com/x"><script>' } as any)).toBe(DEFAULT_FB_PAGE_URL);
    expect(fbPageUrl({ FB_PAGE_URL: "https://www.facebook.com/x?a=1&b=2" } as any)).toBe(DEFAULT_FB_PAGE_URL);
  });
});

describe("offers post wording", () => {
  const pick = (o: Partial<Pick>): Pick => ({
    id: 1, zone: "Botanica", rooms: 2, studio: false, m2: 54, price: 350, sim_median: 452, sim_diff_pct: -22.6,
    sim_saving: 102, floor: 4, total_floors: 9, housing_type: null, street: null,
    images: [], link: "", property_kind: "apartment", offer_type: "De închiriat lunar", ...o,
  });

  it("promises weekdays, not every day, and ends with the comment invitation before the RU line", () => {
    expect(FOLLOW_LINE).toBe("În zilele lucrătoare punem pe pagină chiriile care ies sub prețul zonei.");
    const t = postText(pick({}), [pick({ id: 2 })]);
    expect(t).not.toMatch(/zilnic/i);
    const lines = t.split("\n");
    expect(lines.slice(-4)).toEqual([
      COMMENT_CTA,
      "Ссылки в первом комментарии. Напишите в комментариях район, комнаты и бюджет.",
      "",
      "#chirie #chisinau #apartamente #botanica",
    ]);
    const group = postText(pick({}), [], { followLine: false, hashtags: false }).split("\n");
    expect(group.slice(-2)).toEqual([COMMENT_CTA, "Ссылки в первом комментарии. Напишите в комментариях район, комнаты и бюджет."]);
  });
});

describe("piata: the market this week", () => {
  it("writes the typical rent per sector, rounded to 10 €, the new cheap listings and the invitation, with no link", () => {
    expect(marketText(MARKET)).toBe([
      "Piața chiriilor în Chișinău, 07.12-13.12",
      "Chiria lunară tipică (mediana) a apartamentelor din anunțurile săptămânii, pe sectoare:",
      "",
      "1 cameră",
      "Botanica: 350 €",
      "Buiucani: 380 €",
      "Ciocana: 330 €",
      "",
      "2 camere",
      "Botanica: 460 €",
      "Râșcani: 480 €",
      "Centru: 1 000 €",
      "",
      "Anunțuri noi cu chirie de până la 400 €/lună în aceste 7 zile: 1 214.",
      "",
      COMMENT_CTA,
      "Типичная аренда квартир по секторам Кишинёва за неделю. Напишите в комментариях район, комнаты и бюджет.",
      "",
      "#chirie #chisinau #apartamente #piatachiriilor",
    ].join("\n"));
    expect(textProblems(marketText(MARKET))).toEqual([]);
    expect(hasLink(marketText(MARKET))).toBe(false);
    expect(marketHtml(MARKET)).toContain("1&#8239;000 €");
  });

  it("shows the week's change only where both weeks have enough listings", () => {
    const m = { ...MARKET, one: [sw("Botanica", 1, 400, 380), ...MARKET.one.slice(1)] };
    const t = marketText(m);
    expect(t).toContain("Botanica: 400 € ↑ 5%");
    expect(t).toContain("Săgeata arată schimbarea față de săptămâna dinainte.");
    expect(marketText(MARKET)).not.toContain("Săgeata");
  });

  it("keeps the main sectors in a fixed order and rounds medians to 10 €", () => {
    const rows = [sw("Centru", 1, 500), sw("Poșta Veche", 1, 300), sw("Botanica", 1, 350), sw("Botanica", 2, 450)];
    expect(sectorBlock(rows, 1).map((r) => r.zone)).toEqual(["Botanica", "Centru"]);
    expect([round10(354), round10(355), round10(1004)]).toEqual([350, 360, 1000]);
  });
});

describe("sfat: the weekly tip", () => {
  it("has tips that keep the text rules, carry no link, and one Russian line each", () => {
    expect(new Set(TIPS.map((t) => t.slug)).size).toBe(TIPS.length);
    for (const tip of TIPS) {
      const t = tipText(tip);
      expect(textProblems(t), tip.slug).toEqual([]);
      expect(hasLink(t), tip.slug).toBe(false);
      expect(t.split("\n").filter((l) => /[а-яё]/i.test(l)), tip.slug).toHaveLength(1);
      expect(t.split("\n").at(-4), tip.slug).toBe(COMMENT_CTA);
      expect(tipHtml(tip)).toContain("Sfatul săptămânii");
    }
  });

  it("states the «sub prețul pieței» rule as the database applies it (10% under, 5+ similar, none past 50%)", () => {
    const t = tipText(TIPS.find((x) => x.slug === "subpiata")!);
    expect(t).toContain("cu cel puțin 10% sub mediana");
    expect(t).toContain("cel puțin 5 anunțuri asemănătoare");
    expect(t).toContain("cu peste jumătate sub mediană, nu punem nicio etichetă");
  });

  it("rotates one tip a week, changing on Mondays", () => {
    expect(weekNumber("2026-12-14")).toBe(weekNumber("2026-12-20")); // Monday .. Sunday
    expect(weekNumber("2026-12-21")).toBe(weekNumber("2026-12-14") + 1);
    const seen = Array.from({ length: TIPS.length }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 14 + 7 * i)).toISOString().slice(0, 10);
      return tipOfWeek(d).slug;
    });
    expect(new Set(seen).size).toBe(TIPS.length);
    expect(tipOfWeek("2026-12-14")).toBe(tipOfWeek("2026-12-18"));
  });

  it("builds the sfat draft without a database: page.png and page.txt, no comment", async () => {
    const d = await buildGrowthDraft(null, "sfat", "2026-12-17");
    expect(d.files.map((f) => f.name)).toEqual(["page.png", "page.txt"]);
    expect(d.files[1]!.text).toBe(tipText(tipOfWeek("2026-12-17")));
    expect(d.usedIds).toEqual([]);
    await expect(buildGrowthDraft(null, "piata", "2026-12-17")).rejects.toThrow(/database/);
  });

  it("is chosen with --variant piata / sfat, and those slugs stay valid variants", () => {
    expect(isGrowthVariant("piata")).toBe(true);
    expect(isGrowthVariant("sfat")).toBe(true);
    expect(isGrowthVariant("lista")).toBe(false);
    expect(isGrowthVariant(null)).toBe(false);
    expect(checkVariant("piata")).toBe("piata");
    expect(checkVariant("sfat")).toBe("sfat");
  });

  it("spots links in a text", () => {
    expect(hasLink("vezi https://x.y/z")).toBe(true);
    expect(hasLink("pe rentradar.md")).toBe(true);
    expect(hasLink("www.example.org")).toBe(true);
    expect(hasLink("Chiria tipică: 350 €. Scrieți în comentarii.")).toBe(false);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("piata from the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(async () => { await pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE"); });
  afterAll(() => pool.end());

  const today = chisinauDate();
  const daysAgo = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const rent = (r: Partial<SeedRow> & { price: number }) =>
    seed(pool, { m2: 50, offer: "De închiriat lunar", first_date: daysAgo(3), ...r });

  it("counts new monthly rents up to 400 € from the last 7 days, once per flat", async () => {
    await rent({ price: 400 });
    await rent({ price: 250, zone: "Ciocana" });
    await rent({ price: 401 });
    await rent({ price: 300, first_date: daysAgo(9) }); // older than the week
    await rent({ price: 300, first_date: today }); // today: next week's count
    await rent({ price: 300, offer: "Vând" });
    await rent({ price: 300, city: "Bălți" });
    await rent({ price: 100, m2: 50 }); // 2 €/m²: a junk price
    await pool.query("SELECT refresh_listing_card()");
    expect(await cheapNewCount(pool, today)).toBe(2);
    expect(CHEAP_MAX).toBe(400);
  });

  it("builds the market for the main sectors, or nothing with too few", async () => {
    for (const zone of ["Botanica", "Buiucani", "Râșcani", "Centru"]) {
      for (let i = 0; i < 5; i++) {
        await rent({ price: zone === "Centru" ? 600 : 350, rooms: 1, zone });
        await rent({ price: zone === "Centru" ? 900 : 450, rooms: 2, zone });
      }
    }
    for (let i = 0; i < 5; i++) await rent({ price: 300, rooms: 1, zone: "Poșta Veche" }); // not a main sector
    await pool.query("SELECT refresh_listing_card()");
    const m = (await marketWeek(pool, today))!;
    expect(m.one.map((s) => [s.zone, s.now])).toEqual([["Botanica", 350], ["Buiucani", 350], ["Râșcani", 350], ["Centru", 600]]);
    expect(m.two.map((s) => s.zone)).toEqual(["Botanica", "Buiucani", "Râșcani", "Centru"]);
    expect(m.cheapNew).toBe(15 + 5); // 1 room at 350 € in 3 sectors, and Poșta Veche
    expect(m.from).toBe(daysAgo(7));
    expect(m.to).toBe(daysAgo(1));
    const d = await buildGrowthDraft(pool, "piata", today);
    expect(d.files[1]!.text).toContain("Centru: 600 €");

    await pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE");
    await pool.query("SELECT refresh_listing_card()");
    expect(await marketWeek(pool, today)).toBeNull();
    await expect(buildGrowthDraft(pool, "piata", today)).rejects.toThrow(/not enough listings/);
  });
});
