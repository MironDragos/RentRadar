import { describe, it, expect } from "vitest";
import { parseCardPrice } from "../src/scraper/listPrice.js";
import { planReads, type KnownAd } from "../src/scraper/planReads.js";

describe("parseCardPrice", () => {
  it("reads euros with thousand spaces and skips the per-m² price", () =>
    expect(parseCardPrice("Apartament cu 1 cameră, 44 m², 4 etaj\nChișinău, Botanica\n44 000 €\n1 000 €/m²"))
      .toEqual({ amount: 44000, currency: "EUR" }));
  it("reads MDL and dollars", () => {
    expect(parseCardPrice("…\n955 000 MDL\n32 931 MDL/m²")).toEqual({ amount: 955000, currency: "MDL" });
    expect(parseCardPrice("…\n100 $")).toEqual({ amount: 100, currency: "USD" });
  });
  it("handles non-breaking spaces", () =>
    expect(parseCardPrice("219 900 €")).toEqual({ amount: 219900, currency: "EUR" }));
  it("does not mistake m² for a price", () =>
    expect(parseCardPrice("Apartament cu 2 camere, 45 m², 2 etaj\nPreț negociabil")).toBeNull());
});

describe("planReads", () => {
  const now = new Date("2026-12-10T03:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const ad = (id: number, amount: number | null, currency = "EUR") => ({
    link: `https://999.md/ro/${id}`,
    price: amount === null ? null : { amount, currency: currency as "EUR" },
  });
  const known = (entries: [number, KnownAd][]) => new Map(entries.map(([id, k]) => [String(id), k]));
  const fresh = (price: number, currency = "EUR"): KnownAd => ({ priceOriginal: price, currency, scrapedAt: daysAgo(1), comparePrice: true });

  it("reads new ads, changed prices and unreadable prices; skips the rest", () => {
    const plan = planReads(
      [ad(1, 500), ad(2, 600), ad(3, 700), ad(4, null), ad(5, 800, "MDL")],
      known([[2, fresh(600)], [3, fresh(650)], [4, fresh(1)], [5, fresh(800)]]),
      { now, maxWeekly: 100 },
    );
    expect(plan.links.map((l) => l.split("/").pop())).toEqual(["1", "3", "4", "5"]);
    expect(plan.counts).toEqual({ new: 1, price: 3, weekly: 0, skipped: 1 });
  });

  it("re-reads ads not fully read for a week, oldest first, up to the cap", () => {
    const plan = planReads(
      [ad(1, 1), ad(2, 1), ad(3, 1), ad(4, 1)],
      known([
        [1, { priceOriginal: 1, currency: "EUR", scrapedAt: daysAgo(8), comparePrice: true }],
        [2, { priceOriginal: 1, currency: "EUR", scrapedAt: null, comparePrice: true }],
        [3, { priceOriginal: 1, currency: "EUR", scrapedAt: daysAgo(20), comparePrice: true }],
        [4, { priceOriginal: 1, currency: "EUR", scrapedAt: daysAgo(2), comparePrice: true }],
      ]),
      { now, maxWeekly: 2 },
    );
    // Never-read (2) and the oldest (3) win; 1 waits; 4 is fresh.
    expect(plan.links.map((l) => l.split("/").pop())).toEqual(["2", "3"]);
    expect(plan.counts).toEqual({ new: 0, price: 0, weekly: 2, skipped: 2 });
  });

  it("skips the price check when the stored price isn't this ad's (repost-priced or rejected)", () => {
    const plan = planReads(
      [ad(1, 999), ad(2, 999)],
      known([
        [1, { priceOriginal: 500, currency: "EUR", scrapedAt: daysAgo(1), comparePrice: false }],
        [2, { priceOriginal: null, currency: null, scrapedAt: daysAgo(1), comparePrice: false }],
      ]),
      { now, maxWeekly: 100 },
    );
    expect(plan.counts).toEqual({ new: 0, price: 0, weekly: 0, skipped: 2 });
  });

  it("orders reads by ad id so older ads are seen before their reposts", () => {
    const plan = planReads([ad(30, 1), ad(10, 1), ad(20, 1)], new Map(), { now, maxWeekly: 0 });
    expect(plan.links.map((l) => l.split("/").pop())).toEqual(["10", "20", "30"]);
  });
});
