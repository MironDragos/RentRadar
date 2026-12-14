// npm run fb:reply (src/promo/reply.ts): a short comment with live-checked, tracked links.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import type { Stored, Verified } from "../src/api/verify.js";
import { ddmm } from "../src/promo/links.js";
import { buildReply, distinct, NOTHING } from "../src/promo/reply.js";
import { textProblems } from "../src/promo/text.js";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed } from "./helpers/seed.js";

describe.skipIf(!process.env.TEST_DATABASE_URL)("fb:reply", () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = getTestPool(); await resetTestDb(pool); });
  beforeEach(() => pool.query("TRUNCATE listing, price_history RESTART IDENTITY CASCADE"));
  afterAll(() => pool.end());

  const day = "2026-12-14";
  const ok: Verified = { active: true, price: 0, sameAsDb: true, isRoom: false };
  const rent = (price: number, o: object = {}) =>
    seed(pool, { price, m2: 50, offer: "De închiriat lunar", rooms: 2, zone: "Botanica", lat: 46.98, lon: 28.87, ...o });
  const idsByLink = async () =>
    new Map<string, number>((await pool.query("SELECT id, link FROM listing")).rows.map((r) => [r.link, r.id]));

  it("answers «Botanica 2 camere 400» with up to 3 checked listings and fb-reply links", async () => {
    for (let i = 0; i < 9; i++) await rent(500 + i);
    const good = await rent(380);
    const gone = await rent(350);
    const fair = await rent(400, { m2: 52 });
    await rent(390, { zone: "Centru" }); // other zone
    await rent(360, { rooms: 3 }); // other rooms
    await rent(450); // over budget
    await pool.query("SELECT refresh_listing_card()");
    const ids = await idsByLink();
    const verify = async (l: Stored) => (ids.get(l.link) === gone ? { ...ok, active: false } : ok);
    const r = await buildReply(pool as any, "Botanica 2 camere 400", { day, verify });
    const lines = r.split("\n");
    expect(lines[0]).toBe("Bună ziua, uitați câteva variante potrivite, verificate azi:");
    expect(lines.at(-1)).toBe("Dacă vreți și altă zonă sau alt buget, scrieți și mai căutăm.");
    expect(lines).toHaveLength(4);
    expect(r).toContain(`/anunt/${good}?src=fb-reply-${ddmm(day)}`);
    expect(r).toContain(`/anunt/${fair}?src=fb-reply-${ddmm(day)}`);
    expect(r).not.toContain(`/anunt/${gone}?`);
    expect(lines[1]).toMatch(/^1\. Botanica, 2 camere, 50 m², 380 €\/lună, cu \d+% sub prețul obișnuit: https:/);
    expect(textProblems(r)).toEqual([]);
  });

  it("says «nimic potrivit» when nothing fits, nothing passes the check, or the text is not a search", async () => {
    await rent(380);
    await pool.query("SELECT refresh_listing_card()");
    expect(await buildReply(pool as any, "Ciocana 3 camere 100", { day, verify: async () => ok })).toBe(NOTHING);
    expect(await buildReply(pool as any, "Botanica 2 camere 400", { day, verify: async () => ({ ...ok, sameAsDb: false }) })).toBe(NOTHING);
    expect(await buildReply(pool as any, "salut", { day, verify: async () => ok })).toBe(NOTHING);
  });

  it("allows a single room only when a garsonieră was asked for", async () => {
    await rent(200, { kind: "room", rooms: 1, m2: 18 });
    await pool.query("SELECT refresh_listing_card()");
    const room = async () => ({ ...ok, isRoom: true });
    const r = await buildReply(pool as any, "garsoniera botanica 250", { day, verify: room });
    expect(r).toMatch(/^Bună ziua, am găsit o variantă potrivită, verificată azi:\n1\. Botanica, garsonieră, 18 m², 200 €\/lună/);
  });
});

describe("distinct", () => {
  it("keeps one of an agency's copies (same zone, rooms, price)", () => {
    const p = (id: number, price: number) => ({ id, zone: "Botanica", property_kind: "apartment", rooms: 2, price }) as any;
    expect(distinct([p(1, 390), p(2, 390), p(3, 400)]).map((x) => x.id)).toEqual([1, 3]);
  });
});
