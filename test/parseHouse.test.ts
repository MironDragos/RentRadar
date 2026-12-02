import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { parseAdView } from "../src/scraper/parse.js";
import { normalizeLand } from "../src/scraper/parseHouse.js";

const dir = new URL("./fixtures/adview/", import.meta.url);
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), "utf8"));
const NO_ROOMS = { rooms: null, floor: null };

const CASES: Record<string, Record<string, unknown>> = {
  "house-sale-land": {
    ...NO_ROOMS, property_kind: "house", offer_type: "Vând", m2: 200, land_area: 6, levels: 2,
    currency: "EUR", price: 299900, city: "Chișinău", zone: "Durlești", street: "pacii", houseNumber: "2",
  },
  "house-duplex": {
    ...NO_ROOMS, property_kind: "duplex", m2: 140, land_area: 3, levels: 2,
    city: "Ialoveni", zone: "Ialoveni", street: "codru", houseNumber: "",
  },
  "house-townhouse": {
    ...NO_ROOMS, property_kind: "townhouse", m2: 120, land_area: 1, levels: 2,
    city: "Chișinău", zone: "Bubuieci", houseNumber: "31/E",
  },
  "house-rent-monthly": {
    ...NO_ROOMS, property_kind: "house", offer_type: "De închiriat lunar", price: 500, land_area: null,
    levels: 1, zone: "Centru", city: "Chișinău", houseNumber: "5/2",
  },
  "house-rent-daily": {
    ...NO_ROOMS, offer_type: "De închiriat pe zi", price: 555, land_area: null, levels: 3, zone: "Durlești",
  },
  "house-land-in-m2": { ...NO_ROOMS, land_area: 78, levels: 1, m2: 70, zone: "Merenii Noi", city: "Merenii Noi" },
  "house-ciorescu": { ...NO_ROOMS, land_area: 7, zone: "Ciorescu", city: "Chișinău" },
  "house-telecentru": {
    ...NO_ROOMS, price: 980000, m2: 520, land_area: 6, levels: 3, zone: "Telecentru", street: "martisor",
  },
};

describe("parseAdView on real house ads", () => {
  for (const [name, expected] of Object.entries(CASES)) {
    it(name, () => {
      const r = parseAdView(fixture(name));
      expect(r.ok).toBe(true);
      if (r.ok === true) expect(r.listing).toMatchObject(expected);
    });
  }
});

describe("normalizeLand", () => {
  it("keeps 500 ari", () => expect(normalizeLand(500)).toBe(500));
  it("treats 501 as m²", () => expect(normalizeLand(501)).toBe(5.01));
  it("treats 7800 as m²", () => expect(normalizeLand(7800)).toBe(78));
});

describe("house rejections", () => {
  const withControl = (title: string, change: (v: any) => void) => {
    const a = fixture("house-sale-land");
    const car = a.groups.find((g: any) => g.title === "Caracteristici");
    change(car.controls.find((c: any) => c.title === title).feature.value);
    return a;
  };

  it("rejects an unknown house type", () =>
    expect(parseAdView(withControl("Tip", (v) => (v.translated = "Vilă")))).toEqual({
      ok: false, reason: "unknown_house_type",
    }));

  it("rejects a surface that is not a number", () =>
    expect(parseAdView(withControl("Suprafața totală", (v) => (v.value = "abc")))).toEqual({
      ok: false, reason: "missing_surface",
    }));

  it("rejects land that is not a number", () =>
    expect(parseAdView(withControl("Suprafața terenului", (v) => (v.value = "abc")))).toEqual({
      ok: false, reason: "sanity_check",
    }));

  it("rejects a 15 m² house", () =>
    expect(parseAdView(withControl("Suprafața totală", (v) => (v.value = 15)))).toEqual({
      ok: false, reason: "sanity_check",
    }));

  it("rejects a sale at €50/m²", () => {
    const a = fixture("house-sale-land");
    a.price.value.value = 10000; // 10000 / 200 m² = 50 €/m²
    expect(parseAdView(a)).toEqual({ ok: false, reason: "sanity_check" });
  });
});

describe("apartment ads are never parsed as houses", () => {
  const apartments = readdirSync(dir).filter((f) => !f.startsWith("house-"));
  for (const f of apartments) {
    it(f, () => {
      const r = parseAdView(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
      expect(r.ok).toBe(true);
      if (r.ok === true) {
        expect(["apartment", "room"]).toContain(r.listing.property_kind);
        expect(r.listing).toMatchObject({ land_area: null, levels: null });
      }
    });
  }
});
