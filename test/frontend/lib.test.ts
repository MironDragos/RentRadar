import { describe, it, expect } from "vitest";
import { toApiParams, toUrlParams } from "../../frontend/app/lib/search";
import { eur, eurM2, pct, relDate, listingLine } from "../../frontend/app/lib/format";
import { photoUrl } from "../../frontend/app/lib/photos";

describe("search params", () => {
  it("round-trips a full filter set", () => {
    const url = {
      tip: "vanzare", proprietate: "apartament", camere: "2,3", zona: "rascani,posta-veche", oras: "toata-moldova",
      pret_min: "30000", pret_max: "90000", mp_min: "40", mp_max: "80", pret_mp_max: "1500",
      etaj_min: "2", etaj_max: "9", nu_primul: "1", nu_ultimul: "1", fond: "nou",
      teren_min: "5", teren_max: "10", nivele: "2", scazute: "1", sub_medie: "1", zile: "7",
      poze: "1", harta: "1", inactive: "1", sort: "reducere", pagina: "3", vedere: "harta",
    };
    const api = toApiParams(url);
    expect(api).toMatchObject({
      offer: "sale", kind: "apartment", rooms: "2,3", zones: "rascani,posta-veche", city: "all",
      priceMax: "90000", notFirst: "1", housing: "new", landMin: "5", dropped: "1", belowAvg: "1",
      days: "7", photos: "1", withMap: "1", active: "all", sort: "discount", page: "3", view: "map",
    });
    expect(toUrlParams(api)).toEqual(url);
  });

  it("drops unknown keys and values", () => {
    expect(toApiParams({ tip: "nimic", foo: "bar", sort: "constructor", pret_max: "" })).toEqual({});
  });

  it("defaults the city to Chișinău and leaves it out of the URL", () => {
    expect(toApiParams({}).city).toBeUndefined();
    expect(toUrlParams({ city: "chisinau" })).toEqual({});
    expect(toUrlParams({ city: "balti" })).toEqual({ oras: "balti" });
  });
});

describe("format", () => {
  it("formats money and percentages", () => {
    expect(eur(55330)).toBe("55.330 €");
    expect(eur(400)).toBe("400 €");
    expect(eur(1250000)).toBe("1.250.000 €");
    expect(eurM2(1180.4)).toBe("1.180 €/m²");
    expect(pct(12.34)).toBe("12%");
    expect(eur(null)).toBe("");
  });

  it("formats relative dates", () => {
    const today = new Date(2026, 11, 2);
    expect(relDate("2026-12-02", today)).toBe("azi");
    expect(relDate("2026-12-01", today)).toBe("ieri");
    expect(relDate("2026-11-28", today)).toBe("acum 4 zile");
    expect(relDate("2026-09-12", today)).toBe("12 sep");
    expect(relDate("2025-09-12", today)).toBe("12 sep 2025");
  });

  it("describes listings in one line without nulls", () => {
    expect(listingLine({ property_kind: "apartment", rooms: 2, m2: 54, floor: 3, total_floors: 9, zone: "Botanica" }))
      .toBe("2 camere · 54 m² · etaj 3/9 · Botanica");
    expect(listingLine({ property_kind: "house", m2: 140, land_area: 6, levels: 2, zone: "Durlești" }))
      .toBe("Casă · 140 m² · 6 ari · 2 nivele · Durlești");
    expect(listingLine({ property_kind: "apartment", rooms: 1, m2: 30, floor: null, total_floors: null, zone: null }))
      .toBe("1 cameră · 30 m²");
    expect(listingLine({ property_kind: "room", rooms: 1, m2: 18, floor: 2, total_floors: null, zone: "Centru" }))
      .toBe("Cameră · 18 m² · etaj 2 · Centru");
    const line = listingLine({ property_kind: "duplex", m2: null, land_area: null, levels: 1, zone: "Stăuceni" });
    expect(line).toBe("Duplex · 1 nivel · Stăuceni");
    expect(line).not.toMatch(/null|undefined|NaN/);
  });
});

describe("photos", () => {
  it("builds 999.md image URLs", () => {
    expect(photoUrl("abc.jpg", "small")).toBe("https://i.simpalsmedia.com/999.md/BoardImages/320x240/abc.jpg");
    expect(photoUrl("abc.jpg", "large")).toBe("https://i.simpalsmedia.com/999.md/BoardImages/900x900/abc.jpg");
    expect(photoUrl(null, "small")).toBeNull();
    expect(photoUrl("../x.jpg", "small")).toBeNull();
  });
});
