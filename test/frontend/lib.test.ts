import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ALLOWED_UA, isUnwantedBot } from "../../frontend/app/lib/bots";
import { toApiParams, toUrlParams } from "../../frontend/app/lib/search";
import { eur, eurM2, pct, relDate, listingLine } from "../../frontend/app/lib/format";
import { photoUrl } from "../../frontend/app/lib/photos";
import { fairness } from "../../frontend/app/lib/fairness";
import { movedIds, movedUrl } from "../../frontend/app/lib/oldHost";
import { fbButtonSrc } from "../../frontend/app/lib/promo";

describe("Facebook button on a listing page", () => {
  it("shows only for our Facebook links and keeps the src within 64 characters", () => {
    expect(fbButtonSrc("?src=fb-dm-2812")).toBe("buton-fb-dm-2812");
    expect(fbButtonSrc("?src=tg-canal")).toBeNull();
    expect(fbButtonSrc("")).toBeNull();
    expect(fbButtonSrc(`?src=fb-${"a".repeat(61)}`)).toHaveLength(64);
  });
});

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
    expect(eur(55330)).toBe("55\u00a0330\u00a0€");
    expect(eur(400)).toBe("400\u00a0€");
    expect(eur(1250000)).toBe("1\u00a0250\u00a0000\u00a0€");
    expect(eurM2(1180.4)).toBe("1\u00a0180\u00a0€/m²");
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
      .toBe("2 camere, 54 m², etaj 3/9, Botanica");
    expect(listingLine({ property_kind: "house", m2: 140, land_area: 6, levels: 2, zone: "Durlești" }))
      .toBe("Casă, 140 m², 6 ari, 2 nivele, Durlești");
    expect(listingLine({ property_kind: "apartment", rooms: 1, m2: 30, floor: null, total_floors: null, zone: null }))
      .toBe("1 cameră, 30 m²");
    expect(listingLine({ property_kind: "room", rooms: 1, m2: 18, floor: 2, total_floors: null, zone: "Centru" }))
      .toBe("Cameră, 18 m², etaj 2, Centru");
    const line = listingLine({ property_kind: "duplex", m2: null, land_area: null, levels: 1, zone: "Stăuceni" });
    expect(line).toBe("Duplex, 1 nivel, Stăuceni");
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

import { applyPatch } from "../../frontend/app/lib/searchState";
import { dealReference } from "../../frontend/app/lib/deals";
import { zoneHref, zoneSearchHref } from "../../frontend/app/lib/links";
import { swapSaved } from "../../frontend/app/lib/savedIds";

describe("applyPatch (search URL state)", () => {
  const q = (s: string) => Object.fromEntries(new URLSearchParams(s));
  it("builds on the latest query, not a stale one", () => {
    const a = applyPatch("", { zona: "botanica" });
    expect(q(applyPatch(a, { camere: "2" }))).toEqual({ zona: "botanica", camere: "2" });
  });
  it("drops apartment-only filters for houses and rooms for single rooms", () => {
    expect(q(applyPatch("camere=2&etaj_min=3&fond=nou&zona=centru", { proprietate: "case" }))).toEqual({ proprietate: "case", zona: "centru" });
    expect(q(applyPatch("camere=2&teren_min=5", { proprietate: "camera" }))).toEqual({ proprietate: "camera" });
    expect(q(applyPatch("teren_min=5&nivele=2&camere=3", { proprietate: "apartament" }))).toEqual({ proprietate: "apartament", camere: "3" });
  });
  it("drops the land sort when leaving houses", () => {
    expect(q(applyPatch("proprietate=case&sort=teren", { proprietate: "apartament" }))).toEqual({ proprietate: "apartament" });
  });
  it("drops prices when switching between buying and renting", () => {
    expect(q(applyPatch("tip=vanzare&pret_min=30000&pret_mp_max=1500&zona=centru", { tip: "chirie" }))).toEqual({ tip: "chirie", zona: "centru" });
    expect(q(applyPatch("tip=chirie&pret_max=500", { tip: "chirie" }))).toEqual({ tip: "chirie", pret_max: "500" });
  });
  it("resets the page unless the patch sets it", () => {
    expect(q(applyPatch("pagina=3&zona=centru", { camere: "1" }))).toEqual({ zona: "centru", camere: "1" });
    expect(q(applyPatch("zona=centru", { pagina: "2" }))).toEqual({ zona: "centru", pagina: "2" });
  });
});

describe("dealReference", () => {
  const base = { property_kind: "apartment", rooms: 2, zone: "Botanica", zone_avg_price_m2: 1180, discount_pct: 12.4 };
  it("describes the comparison group", () => {
    expect(dealReference(base)).toBe("12% sub media (2 camere, Botanica: 1\u00a0180\u00a0€/m²)");
    expect(dealReference({ ...base, property_kind: "room", rooms: 1 })).toBe("12% sub media (camere de închiriat, Botanica: 1\u00a0180\u00a0€/m²)");
    expect(dealReference({ ...base, property_kind: "house", rooms: null })).toBe("12% sub media (case, Botanica: 1\u00a0180\u00a0€/m²)");
  });
  it("never shows a 0% deal", () => {
    expect(dealReference({ ...base, discount_pct: 0.3 })).toBe("");
    expect(dealReference({ ...base, discount_pct: null })).toBe("");
  });
});

describe("format: small €/m²", () => {
  it("keeps a decimal for rent-sized €/m²", () => {
    expect(eurM2(5.32)).toBe("5,3\u00a0€/m²");
    expect(eurM2(1180.4)).toBe("1\u00a0180\u00a0€/m²");
  });
});

describe("zone links", () => {
  it("adds the city outside Chișinău", () => {
    expect(zoneHref("Botanica", "Chișinău")).toBe("/zone/botanica");
    expect(zoneHref("Centru", "Bălți")).toBe("/zone/centru?oras=balti");
    expect(zoneSearchHref("Bender/Tighina", "Bender/Tighina")).toBe("/cauta?zona=bender-tighina&oras=bender-tighina");
    expect(zoneSearchHref("Râșcani", "Chișinău")).toBe("/cauta?zona=rascani");
  });
});

describe("swapSaved", () => {
  it("replaces reposts by their apartment once, never removing anything", () => {
    expect(swapSaved([1, 2, 3], new Map([[1, 10], [3, 10]]))).toEqual([10, 2]);
    expect(swapSaved([10, 1], new Map([[1, 10]]))).toEqual([10]);
    expect(swapSaved([5], new Map())).toEqual([5]);
  });
});

describe("toApiParams: filters that can't apply", () => {
  it("ignores rooms for a single room", () => {
    expect(toApiParams({ proprietate: "camera", camere: "2" })).not.toHaveProperty("rooms");
    expect(toApiParams({ proprietate: "apartament", camere: "2" })).toHaveProperty("rooms", "2");
  });
});

import { cityParam } from "../../frontend/app/lib/pageParams";

describe("cityParam", () => {
  it("is undefined when missing or unsafe, the slug otherwise", () => {
    expect(cityParam({})).toBeUndefined();
    expect(cityParam({ oras: "" })).toBeUndefined();
    expect(cityParam({ oras: "../x" })).toBeUndefined();
    expect(cityParam({ oras: "balti" })).toBe("balti");
  });
});

describe("fairness", () => {
  it("has nothing to say without a trusted comparison", () => {
    expect(fairness(null)).toBeNull();
  });
  it("calls small gaps an ordinary price", () => {
    expect(fairness(3.8)).toMatchObject({ level: 0, label: "Preț obișnuit pentru zonă" });
    expect(fairness(-4.9)).toMatchObject({ level: 0 });
  });
  it("names cheaper and pricier listings with the rounded gap", () => {
    expect(fairness(11.6)).toMatchObject({ level: -1, label: "Cu 12% sub media zonei" });
    expect(fairness(21)).toMatchObject({ level: -2 });
    expect(fairness(-8)).toMatchObject({ level: 1, label: "Cu 8% peste media zonei" });
    expect(fairness(-30)).toMatchObject({ level: 2 });
  });
  it("places the marker left for cheaper, right for pricier, inside the bar", () => {
    expect(fairness(0)!.position).toBeCloseTo(0.5);
    expect(fairness(15)!.position).toBeLessThan(0.5);
    expect(fairness(-15)!.position).toBeGreaterThan(0.5);
    expect(fairness(90)!.position).toBeGreaterThan(0);
    expect(fairness(-90)!.position).toBeLessThan(1);
  });
});

import { DICTS } from "../../frontend/app/lib/i18n";
import { plural } from "../../frontend/app/lib/i18n";
import { facts, zoneName } from "../../frontend/app/lib/text";
import { beads, verdictOf } from "../../frontend/app/lib/verdict";

describe("i18n plurals", () => {
  it("uses Romanian and Russian forms", () => {
    const ads = DICTS.ro.common.ads;
    expect(plural("ro", 1, ads)).toBe("anunț");
    expect(plural("ro", 5, ads)).toBe("anunțuri");
    expect(plural("ro", 25, ads)).toBe("de anunțuri");
    const ru = DICTS.ru.common.rooms;
    expect([1, 3, 5, 21, 12].map((n) => plural("ru", n, ru))).toEqual([ru[0], ru[1], ru[2], ru[0], ru[2]]);
  });
});

describe("text", () => {
  it("names sectors in Russian and describes a flat", () => {
    expect(zoneName("ru", "Botanica")).toBe("Ботаника");
    expect(zoneName("ru", "Tohatin")).toBe("Тохатин");
    expect(facts("ro", DICTS.ro, { property_kind: "apartment", rooms: 2, m2: 65 })).toBe("2 camere · 65 m²");
  });
});

describe("verdict", () => {
  const x = { offer_type: "Vând", price: 88350, m2: 57, zone: "Ciocana", verdict: "under", sim_n: 306, sim_scope: "zone",
    sim_median: 2168, sim_diff_pct: -28.5, sim_cheaper_share: 9, sim_points: [1300, 1408, 1900, 2168, 2500, 2806, 3000], sim_saving: 35200 };
  it("words an under-market ad with a signed badge", () => {
    const v = verdictOf("ro", DICTS.ro, x)!;
    expect(v.level).toBe("under");
    expect(v.badge).toBe("−29% (−35\u00a0200\u00a0€)");
    expect(v.sentence).toBe("Mai ieftin decât 9 din 10 anunțuri similare din Ciocana");
  });
  it("gives no verdict without a comparison", () => {
    expect(verdictOf("ro", DICTS.ro, { ...x, verdict: null })).toBeNull();
  });
  it("keeps this ad's bead inside the string", () => {
    const b = beads(x.sim_points, 88350 / 57);
    expect(b.dots).toHaveLength(5);
    expect(b.me).toBeGreaterThan(0);
    expect(b.me).toBeLessThan(100);
  });
});

describe("text for rental groups", async () => {
  const { groupText, usualPrice } = await import("../../frontend/app/lib/groupText");
  const flat = {
    offer_type: "De închiriat lunar", property_kind: "apartment", rooms: 1, studio: true, m2: 28,
    zone: "Botanica", street: "dacia", city: "Chișinău", price: 350, sim_median: 402.5,
    link: "https://999.md/ro/106162493",
  };

  it("says zone, street, rooms, m², price, the usual price and the 999 link, in RO and RU", () => {
    expect(groupText("ro", flat)).toBe(
      "Chirie: Garsonieră, 28 m²\nBotanica, str. Dacia\nPreț: 350 €/lună (anunțuri similare: de obicei ~400 €/lună)\nhttps://999.md/ro/106162493");
    const ru = groupText("ru", flat);
    expect(ru).toContain("Ботаника");
    expect(ru).toContain("Цена: 350 €/мес.");
    expect(ru).toContain("https://999.md/ru/106162493");
  });

  it("never names the site, never shouts, never uses em dashes", () => {
    for (const lang of ["ro", "ru"] as const) {
      const s = groupText(lang, { ...flat, sim_median: null, link: null });
      expect(s).not.toMatch(/RentRadar|!|—/i);
      expect(s).not.toContain("obicei");
    }
  });

  it("turns a sale's median €/m² into a total, rounded to the thousand", () => {
    expect(usualPrice({ ...flat, offer_type: "Vând", price: 60000, m2: 50, sim_median: 1234 })).toBe(62000);
  });
});

describe("tracked link source", async () => {
  const { promoSrc } = await import("../../frontend/app/lib/promo");
  it("reads ?src= and ignores anything else", () => {
    expect(promoSrc("?src=fb-preturimici-1412")).toBe("fb-preturimici-1412");
    expect(promoSrc("?src=FB-Page-1412&fbclid=x")).toBe("fb-page-1412");
    expect(promoSrc("")).toBeNull();
    expect(promoSrc("?src=<script>")).toBeNull();
    expect(promoSrc(`?src=${"a".repeat(65)}`)).toBeNull();
  });
});

describe("the old site address", () => {
  const old = "rent-radar-front.vercel.app";
  const to = (path: string, search = "", lang?: string) => movedUrl(old, path, search, lang);
  it("sends every page to the new one with the same path and query", () => {
    expect(to("/anunt/7", "?src=fb-dm-2812&fbclid=x")).toBe("https://vreauchirie.md/anunt/7?src=fb-dm-2812&fbclid=x");
    expect(to("/ru/anunt/7")).toBe("https://vreauchirie.md/ru/anunt/7");
    expect(to("//evil.example/x")!.startsWith("https://vreauchirie.md/")).toBe(true);
  });
  it("keeps Russian readers in Russian", () => {
    expect(to("/", "", "ru")).toBe("https://vreauchirie.md/ru");
    expect(to("/anunt/7", "?hl=ro", "ru")).toBe("https://vreauchirie.md/anunt/7?hl=ro");
  });
  it("leaves the new address, previews and the saved-ads handover alone", () => {
    expect(movedUrl("vreauchirie.md", "/", "")).toBeNull();
    expect(movedUrl("rent-radar-git-x.vercel.app", "/", "")).toBeNull();
    expect(to("/salvate", "?muta=1", "ru")).toBeNull();
    expect(movedIds("#s=5,7")).toEqual([5, 7]);
    expect(movedIds("#s=<x>")).toEqual([]);
  });
});

describe("robots on the site", () => {
  const UNWANTED = [
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.107 Mobile Safari/537.36 (compatible; GoogleOther)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))",
    "meta-externalagent/1.1", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.3; +https://openai.com/gptbot)",
    "SomeNewBot/1.0", "newthing-crawler", "Mozilla/5.0 (compatible; NeverSeen/2.0)",
  ];
  const SCRIPTS = ["python-requests/2.32", "curl/8.5.0", "node", "Go-http-client/2.0", "okhttp/4.12", "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/159.0 Safari/537.36"];
  const WELCOME = [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Googlebot-Image/1.0",
    "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)", "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", "TelegramBot (like TwitterBot)", "WhatsApp/2.23.20.0", "Twitterbot/1.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/24A437 Safari/604.1 [FBAN/FBIOS;FBAV/591.0.0.56.71;FBLC/ro_RO]",
    "Mozilla/5.0 (Linux; Android 16; 25062RN2DE) AppleWebKit/537.36 Version/4.0 Chrome/159.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/591.1.0.61.56;IABMV/1;]",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/24A437 Instagram 400.0.0.1 (iPhone17,3; iOS 27_0; ro_RO)",
    "Mozilla/5.0 (Linux; Android 13; CUBOT X70) AppleWebKit/537.36 Chrome/158.0 Mobile Safari/537.36", "Mozilla/5.0 (Linux; Android 13; Cubot P80) Chrome/158.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  ];
  it("lets in people, search engines and link previews, and nobody else who says they are a robot", () => {
    expect([...UNWANTED, ...SCRIPTS, "", null].filter((ua) => !isUnwantedBot(ua))).toEqual([]);
    expect(WELCOME.filter((ua) => isUnwantedBot(ua))).toEqual([]);
  });
  it("has the same rule on the API, but leaves our own scripts and the click counter alone", () => {
    const rule = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")).redirects[0];
    expect(rule.missing[0].value).toBe(ALLOWED_UA);
    const turnedAway = (ua: string) => new RegExp(`^${rule.has[0].value}$`).test(ua) && !new RegExp(`^${ALLOWED_UA}$`).test(ua);
    expect(UNWANTED.filter((ua) => !turnedAway(ua))).toEqual([]);
    expect([...SCRIPTS, ...WELCOME].filter(turnedAway)).toEqual([]);
    expect(rule.source).toContain("(?!promo/)");
  });
});
