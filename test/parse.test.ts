import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseAdView } from "../src/scraper/parse.js";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/adview/${name}.json`, import.meta.url), "utf8"));

const CASES: Record<string, Record<string, unknown>> = {
  "sale-eur-botanica": {
    id_extern: "106063455", offer_type: "Vând", price: 155000, price_original: 155000,
    currency: "EUR", rooms: 3, floor: 5, m2: 71, street: "cuza voda", houseNumber: "14",
    zone: "Botanica", city: "Chișinău", property_kind: "apartment", housing_type: "Secundar",
  },
  "sale-eur-slash-house": { street: "tudor strisca", houseNumber: "19/3", rooms: 2 },
  "no-house-buiucani": { street: "ion creanga", houseNumber: "" },
  "rent-daily-rascani": {
    offer_type: "De închiriat pe zi", currency: "MDL", price_original: 400, price: 20,
    street: "moscova", houseNumber: "2",
  },
  "rent-mdl-balti": {
    currency: "MDL", price_original: 2850, price: 142.5, zone: "Bălți", city: "Bălți",
    street: "ivan conev",
  },
  "rent-usd-tiraspol": {
    currency: "USD", price_original: 1000, price: 854.7, zone: "Tiraspol", city: "Tiraspol",
    street: "ушакова", houseNumber: "17/5",
  },
  "rent-monthly-centru": { offer_type: "De închiriat lunar", price: 750, rooms: 1, floor: 9 },
  "room-botanica": { rooms: 1, property_kind: "room", m2: 12, street: "independentei" },
  "room-cyrillic-telecentru": {
    rooms: 1, property_kind: "room", currency: "MDL", price: 175, street: "ион нистор",
    houseNumber: "28B", zone: "Telecentru", city: "Chișinău",
  },
  "rooms5-sale-ciocana": { rooms: 5, zone: "Ciocana" },
  "rooms5-cricova": { rooms: 5, zone: "Cricova", city: "Chișinău" },
  "sale-balti": { rooms: 4, zone: "Bălți", city: "Bălți" },
  "sale-usd-bender": {
    currency: "USD", price_original: 45000, price: 38461.54, street: "првомаиская",
    zone: "Bender/Tighina", city: "Bender/Tighina",
  },
  "suburb-durlesti": { zone: "Durlești", city: "Chișinău", houseNumber: "4/E" },
  "cyrillic-rascani": { street: "богдан воевод", price: 999, floor: 15 },
};

describe("parseAdView on real fixtures", () => {
  for (const [name, expected] of Object.entries(CASES)) {
    it(name, () => {
      const r = parseAdView(fixture(name));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.listing).toMatchObject(expected);
    });
  }
});

describe("parseAdView on malformed input never throws", () => {
  const base = () => fixture("sale-eur-botanica");
  const withoutControl = (title: string) => {
    const a = base();
    const car = a.groups.find((g: any) => g.title === "Caracteristici");
    car.controls = car.controls.filter((c: any) => c.title !== title);
    return a;
  };

  it.each([
    ["empty object", {}],
    ["no groups", { ...base(), groups: [] }],
    ["null", null],
  ])("%s", (_n, input) => {
    const r = parseAdView(input);
    expect(r.ok).toBe(false);
    expect((r as { reason?: string }).reason).toBeTruthy();
  });

  it.each(["Suprafață totală", "Etaj", "Număr de camere", "Fond locativ"])(
    "missing %s",
    (title) => {
      const r = parseAdView(withoutControl(title));
      expect(r.ok).toBe(false);
    },
  );

  it("unknown rooms text is rejected", () => {
    const a = base();
    const car = a.groups.find((g: any) => g.title === "Caracteristici");
    const rooms = car.controls.find((c: any) => c.title === "Număr de camere");
    rooms.feature.value.translated = "Garaj";
    const r = parseAdView(a);
    expect(r).toEqual({ ok: false, reason: "unknown_rooms" });
  });

  it("unknown currency is rejected", () => {
    const a = base();
    a.price.value.unit = "UNIT_GBP";
    expect(parseAdView(a).ok).toBe(false);
  });
});
