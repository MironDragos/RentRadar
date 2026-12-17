// npm run fb:draft (src/promo/*): picking, live checks, texts, group variants.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import type { Stored, Verified } from "../src/api/verify.js";
import { buildDraft } from "../src/promo/draft.js";
import { parseGroups } from "../src/promo/groups.js";
import { ddmm, trackedUrl } from "../src/promo/links.js";
import type { Pick } from "../src/promo/pick.js";
import { commentText, postText, shockLine, textProblems } from "../src/promo/text.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

const pick = (o: Partial<Pick>): Pick => ({
  id: 1, zone: "Botanica", rooms: 2, studio: false, m2: 54, price: 350, sim_median: 452, sim_diff_pct: -22.6,
  sim_saving: 102, floor: 4, total_floors: 9, housing_type: "Construcţii noi", street: "dacia",
  images: [], link: "https://999.md/ro/1", property_kind: "apartment", offer_type: "De închiriat lunar", ...o,
});

describe("post texts", () => {
  const shock = pick({ id: 7 });
  const others = [pick({ id: 8, zone: "Centru", rooms: 1, m2: 40, price: 380, sim_median: 470 }), pick({ id: 9, studio: true, rooms: 1, m2: 31, price: 250, sim_median: 300 })];

  it("has the shock line with «de obicei», details, two bullets, the fixed lines, RU and hashtags", () => {
    expect(postText(shock, others)).toBe([
      "350 €/lună pentru 2 camere, 54 m² în Botanica, de obicei ~450 €.",
      "Str. Dacia, etajul 4 din 9, bloc nou, cu 23% sub prețul obișnuit.",
      "",
      "• Centru, 1 cameră, 40 m²: 380 €/lună (de obicei ~470 €)",
      "• Botanica, garsonieră, 31 m²: 250 €/lună (de obicei ~300 €)",
      "",
      "Linkurile sunt în primul comentariu, verificate azi dimineață.",
      "În zilele lucrătoare punem pe pagină chiriile care ies sub prețul zonei.",
      "",
      "Căutați chirie? Scrieți în comentarii zona, câte camere vă trebuie și bugetul, iar noi vă răspundem cu variante.",
      "Ссылки в первом комментарии. Напишите в комментариях район, комнаты и бюджет.",
      "",
      "#chirie #chisinau #apartamente #botanica #centru",
    ].join("\n"));
  });

  it("drops the follow line and hashtags where a group doesn't allow them", () => {
    const t = postText(shock, others, { followLine: false, hashtags: false });
    expect(t).not.toContain("punem pe pagină");
    expect(t).not.toContain("#");
    expect(t).toContain("Linkurile sunt în primul comentariu");
  });

  it("puts tracked links to our site in the comment", () => {
    expect(ddmm("2026-12-14")).toBe("1412");
    const c = commentText([shock, ...others], "preturimici", "2026-12-14");
    expect(c.split("\n")[0]).toBe(`1. Botanica, 2 camere, 350 €/lună: ${trackedUrl(7, "preturimici", "2026-12-14")}`);
    expect(c).toContain("https://rent-radar-front.vercel.app/anunt/7?src=fb-preturimici-1412");
    expect(c.trim().split("\n").at(-1)).toBe("Все объявления проверены сегодня утром.");
  });

  it("never has an exclamation mark, an em dash or the source site's name", () => {
    expect(textProblems(postText(shock, others) + commentText([shock], "page", "2026-12-14"))).toEqual([]);
    expect(textProblems("Super ofertă!")).toEqual(["exclamation mark"]);
    expect(textProblems("a — b")).toEqual(["em dash"]);
    expect(textProblems("Văzut pe 999")).toEqual(["mentions 999"]);
    expect(textProblems("https://rent-radar-front.vercel.app/anunt/99912?src=fb-page-1412")).toEqual([]);
    expect(shockLine(pick({ price: 1200, sim_median: 1500 }))).toContain("1 200 €/lună");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("buildDraft on the database", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(() => pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE"));
  afterAll(() => pool.end());

  const day = new Date().toISOString().slice(0, 10);
  const rent = (price: number, o: object = {}) =>
    seed(pool, { price, m2: 50, offer: "De închiriat lunar", rooms: 2, lat: 46.98, lon: 28.87, ...o });
  const market = async () => { for (let i = 0; i < 9; i++) await rent(700); };
  const ok: Verified = { active: true, price: 0, sameAsDb: true, isRoom: false };
  const groups = parseGroups([{ slug: "preturimici", name: "P", url: "https://www.facebook.com/groups/p", mode: "native", maxPrice: 500, allowFollowLine: false, allowHashtags: false, notes: "" }]);

  it("picks 3 verified listings, the shock first, a variant per native group, and skips used ids", async () => {
    await market();
    const a = await rent(560); // −20%
    const b = await rent(480); // −31%: the shock
    const c = await rent(520); // −26%
    const gone = await rent(450); // −36%, but no longer online
    const used = await rent(470); // already posted
    const old = await rent(400, { first_date: "2026-01-01" }); // not new
    const small = await rent(300, { m2: 25 }); // under 30 m²
    await pool.query("SELECT refresh_listing_card()");
    const checked: number[] = [];
    const ids = new Map<string, number>();
    for (const [id, link] of (await pool.query("SELECT id, link FROM listing")).rows.map((r) => [r.id, r.link])) ids.set(link, id);
    const verify = async (l: Stored): Promise<Verified> => {
      const id = ids.get(l.link)!;
      checked.push(id);
      return id === gone ? { ...ok, active: false } : ok;
    };
    const d = await buildDraft(pool as any, { day, used: [used], verify, groups });
    const page = d.files.find((f) => f.name === "page.txt")!.text!;
    expect(page.split("\n")[0]).toBe("480 €/lună pentru 2 camere, 50 m² în Botanica, de obicei ~700 €.");
    const comment = d.files.find((f) => f.name === "comment.txt")!.text!;
    for (const id of [a, b, c]) expect(comment).toContain(`/anunt/${id}?src=fb-page-${ddmm(day)}`);
    expect(checked).not.toContain(used);
    expect(checked).not.toContain(old);
    expect(checked).not.toContain(small);
    expect(checked.filter((x) => x === gone)).toHaveLength(1); // checked once, not again for the group
    // preturimici: at most 500 € → only b (480) among the page's; no follow line, no hashtags.
    const g = d.files.find((f) => f.name === "group-preturimici.txt")!.text!;
    expect(g).not.toContain("punem pe pagină");
    expect(g).not.toContain("#");
    expect(d.files.find((f) => f.name === "group-preturimici-comment.txt")!.text).toContain(`src=fb-preturimici-${ddmm(day)}`);
    expect(d.notes).toEqual(["preturimici: only 1 listing(s) at or under 500 €"]);
    expect(d.usedIds.sort()).toEqual([a, b, c].sort());
    expect(d.files.map((f) => f.name)).toEqual([
      "page.png", "page.txt", "comment.txt", "group-preturimici.png", "group-preturimici.txt", "group-preturimici-comment.txt",
    ]);
  });

  it("refuses to make a post with fewer than 3 verified listings", async () => {
    await market();
    await rent(500);
    await rent(520);
    await pool.query("SELECT refresh_listing_card()");
    await expect(buildDraft(pool as any, { day, used: [], verify: async () => ok, groups: [] })).rejects.toThrow(/only 2 of 3/);
  });
});
