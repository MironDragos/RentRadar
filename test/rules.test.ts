import { describe, it, expect } from "vitest";
import { isRepostMatch, REPOST_RULES, HOUSE_REPOST_RULES, type MatchFields } from "../src/dedup/rules.js";

const NOW = new Date("2026-12-02T03:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

const ad = (o: Partial<MatchFields> = {}): MatchFields => ({
  street: "cuza voda", houseNumber: "14", zone: "Botanica", rooms: 2, floor: 3,
  offerType: "Vând", m2: 60, priceEur: 100000, kind: "apartment", landArea: null, levels: null, ...o,
});
const old = (o: Partial<MatchFields> = {}, seen = daysAgo(1)) => ({ ...ad(o), lastSeen: seen });

describe("isRepostMatch with house number", () => {
  it("matches the same apartment", () => expect(isRepostMatch(ad(), old(), NOW)).toBe(true));
  it("allows m² +5", () => expect(isRepostMatch(ad({ m2: 65 }), old(), NOW)).toBe(true));
  it("rejects m² +5.1", () => expect(isRepostMatch(ad({ m2: 65.1 }), old(), NOW)).toBe(false));
  it("allows price +20%", () => expect(isRepostMatch(ad({ priceEur: 120000 }), old(), NOW)).toBe(true));
  it("rejects price +21%", () => expect(isRepostMatch(ad({ priceEur: 121000 }), old(), NOW)).toBe(false));
  it("allows an ad last seen 60 days ago", () =>
    expect(isRepostMatch(ad(), old({}, daysAgo(60)), NOW)).toBe(true));
  it("rejects an ad last seen 61 days ago", () =>
    expect(isRepostMatch(ad(), old({}, daysAgo(61)), NOW)).toBe(false));
  it("rejects an earlier ad still seen on the day the new ad appeared", () =>
    expect(isRepostMatch(ad(), old({}, daysAgo(0)), NOW)).toBe(false));
  it("rejects a different floor", () => expect(isRepostMatch(ad({ floor: 4 }), old(), NOW)).toBe(false));
  it("rejects a different house", () =>
    expect(isRepostMatch(ad({ houseNumber: "16" }), old(), NOW)).toBe(false));
  it("rejects a different offer type", () =>
    expect(isRepostMatch(ad({ offerType: "De închiriat lunar" }), old(), NOW)).toBe(false));
});

describe("isRepostMatch without house number", () => {
  const noHouse = { houseNumber: "" };
  it("matches when every field is exact", () =>
    expect(isRepostMatch(ad(noHouse), old(noHouse), NOW)).toBe(true));
  it("rejects m² off by 1", () =>
    expect(isRepostMatch(ad({ ...noHouse, m2: 61 }), old(noHouse), NOW)).toBe(false));
  it("rejects any price difference", () =>
    expect(isRepostMatch(ad({ ...noHouse, priceEur: 100001 }), old(noHouse), NOW)).toBe(false));
  it("rejects a different zone", () =>
    expect(isRepostMatch(ad({ ...noHouse, zone: "Centru" }), old(noHouse), NOW)).toBe(false));
});

it("exposes the agreed rule values", () =>
  expect(REPOST_RULES).toEqual({ windowDays: 60, m2Tolerance: 5, priceTolerance: 0.2 }));

describe("isRepostMatch for houses", () => {
  const house = (o: Partial<MatchFields> = {}): MatchFields => ({
    street: "pacii", houseNumber: "2", zone: "Durlești", rooms: null, floor: null,
    offerType: "Vând", m2: 200, priceEur: 300000, kind: "house", landArea: 6, levels: 2, ...o,
  });
  const oldHouse = (o: Partial<MatchFields> = {}) => ({ ...house(o), lastSeen: daysAgo(1) });
  const match = (n: Partial<MatchFields>, o: Partial<MatchFields> = {}) =>
    isRepostMatch(house(n), oldHouse(o), NOW);

  it("uses its own tolerances", () => expect(HOUSE_REPOST_RULES).toEqual({
    windowDays: 60, m2Tolerance: 10, landTolerance: 0.5, priceTolerance: 0.2,
  }));
  it("matches m² +10", () => expect(match({ m2: 210 })).toBe(true));
  it("rejects m² +10.1", () => expect(match({ m2: 210.1 })).toBe(false));
  it("matches land +0.5", () => expect(match({ landArea: 6.5 })).toBe(true));
  it("rejects land +0.6", () => expect(match({ landArea: 6.6 })).toBe(false));
  it("ignores land missing on one side", () => expect(match({ landArea: null })).toBe(true));
  it("ignores levels missing on one side", () => expect(match({ levels: null })).toBe(true));
  it("rejects different levels", () => expect(match({ levels: 1 })).toBe(false));
  it("rejects house vs duplex", () => expect(match({ kind: "duplex" })).toBe(false));
  it("matches price -20%", () => expect(match({ priceEur: 240000 })).toBe(true));
  it("rejects price -21%", () => expect(match({ priceEur: 237000 })).toBe(false));
  it("rejects a parallel listing seen today", () =>
    expect(isRepostMatch(house(), { ...house(), lastSeen: NOW }, NOW)).toBe(false));
  it("without a number needs exact m², land and price", () => {
    const n = { houseNumber: "" };
    expect(match(n, n)).toBe(true);
    expect(match({ ...n, landArea: 6.5 }, n)).toBe(false);
    expect(match({ ...n, m2: 201 }, n)).toBe(false);
  });
  it("never matches an apartment", () =>
    expect(isRepostMatch(house(), { ...house({ kind: "apartment", rooms: 2, floor: 1 }), lastSeen: daysAgo(1) }, NOW)).toBe(false));
});
