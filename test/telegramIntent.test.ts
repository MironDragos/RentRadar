// Typed text → a prefilled "Caută acum".
import { describe, it, expect } from "vitest";
import { searchFromText } from "../src/telegram/intent.js";
import { STUDIO, ZONES } from "../src/telegram/search.js";

const z = (...names: string[]) => names.reduce((m, n) => m | (1 << ZONES.indexOf(n as any)), 0);

describe("search from typed text", () => {
  it("reads the building: new, old, and «not old»", () => {
    const b = (t: string) => searchFromText(t)?.build;
    for (const t of ["chirie bloc nou Botanica", "2 camere în bloc nou 400", "construcții noi Ciocana", "Construcţie nouă", "chirie fără bloc vechi",
      "2 camere, nu în bloc vechi", "снять новострой", "двушка в новострое", "квартира в новом доме", "только не старый фонд, Центр"]) expect(b(t), t).toBe("n");
    for (const t of ["bloc vechi Botanica", "fond secundar", "старый фонд 2 комнаты", "вторичка Чеканы", "fără bloc nou"]) expect(b(t), t).toBe("o");
    for (const t of ["2 camere Botanica 400", "bloc nou sau vechi, Botanica", "bloc nou sau bloc vechi", "chirie bloc", "купить новый дом", "cumpăr casă bloc nou"]) expect(b(t), t).toBeUndefined();
    expect(searchFromText("2 camere Botanica bloc nou 400"))
      .toEqual({ svc: "r", zones: z("Botanica"), rooms: 2, price: 0, amount: 400, page: 0, build: "n" });
  });

  it("reads rooms, sectors and a price, in Romanian or Russian", () => {
    expect(searchFromText("2 camere Botanica 400")).toEqual({ svc: "r", zones: z("Botanica"), rooms: 2, price: 0, amount: 400, page: 0 });
    expect(searchFromText("caut chirie 1 cameră pe Râșcani sau Ciocana până la 350€"))
      .toEqual({ svc: "r", zones: z("Râșcani", "Ciocana"), rooms: 1, price: 0, amount: 350, page: 0 });
    expect(searchFromText("снять двушку на Ботанике до 450 евро"))
      .toEqual({ svc: "r", zones: z("Botanica"), rooms: 2, price: 0, amount: 450, page: 0 });
    expect(searchFromText("купить 3-комнатную квартиру Центр 90 тыс"))
      .toEqual({ svc: "s", zones: z("Centru"), rooms: 3, price: 0, amount: 90000, page: 0 });
  });

  it("reads studios: garsonieră, гостинка, студия", () => {
    for (const t of ["garsonieră Botanica 300", "garsoniera botanica 300", "гостинка Ботаника 300", "студия на Ботанике до 300"]) {
      expect(searchFromText(t), t).toMatchObject({ svc: "r", rooms: STUDIO, zones: 1 << ZONES.indexOf("Botanica"), amount: 300 });
    }
    expect(searchFromText("cumpăr garsonieră Ciocana 35000")).toMatchObject({ svc: "s", rooms: STUDIO, amount: 35000 });
  });

  it("tells services apart", () => {
    expect(searchFromText("apartament 2 camere 75000")!.svc).toBe("s"); // a sale-sized price
    expect(searchFromText("cumpăr casă Durlești 120 mii")).toMatchObject({ svc: "h", rooms: 0, amount: 120000 });
    expect(searchFromText("квартира посуточно Центр")).toMatchObject({ svc: "d", zones: z("Centru") });
    expect(searchFromText("Telecentru")).toMatchObject({ svc: "r", zones: z("Telecentru") }); // not Centru
    expect(searchFromText("Телецентр")).toMatchObject({ zones: z("Telecentru") });
    expect(searchFromText("Poșta Veche 2 camere")).toMatchObject({ zones: z("Poșta Veche"), rooms: 2 });
  });

  it("doesn't read a size as a price, and ignores prices that make no sense", () => {
    expect(searchFromText("2 camere 55 m2 Botanica")).toMatchObject({ rooms: 2, amount: undefined });
    expect(searchFromText("chirie 2 camere 3")).toMatchObject({ rooms: 2, amount: undefined });
    expect(searchFromText("5 camere")).toMatchObject({ rooms: 4 });
  });

  it("leaves ordinary messages alone", () => {
    for (const t of ["salut", "ceva oarecare", "mulțumesc!", "привет", "ok"]) expect(searchFromText(t), t).toBeNull();
  });

  it("reads price ranges, minimums, lei and dollars (Dec 12 bug: «300-400» meant «up to 300»)", () => {
    const p = (t: string) => { const s = searchFromText(t)!; return [s.svc, s.min, s.amount]; };
    expect(p("chirie 300-400 euro")).toEqual(["r", 300, 400]);
    expect(p("chirie între 300 și 400")).toEqual(["r", 300, 400]);
    expect(p("de la 300 la 400 euro chirie")).toEqual(["r", 300, 400]);
    expect(p("снять двушку от 300 до 450 евро")).toEqual(["r", 300, 450]);
    expect(p("chirie botanica de la 400 euro")).toEqual(["r", 400, undefined]);
    expect(p("больше 500 евро аренда")).toEqual(["r", 500, undefined]);
    expect(p("chirie botanica 8000 lei")).toEqual(["r", undefined, 400]);
    expect(p("chirie 10 mii lei")).toEqual(["r", undefined, 500]);
    expect(p("pe zi 600 lei")).toEqual(["d", undefined, 30]);
    expect(p("cumpar 2 camere 1.200.000 lei")).toEqual(["s", undefined, 60000]);
    expect(p("chirie 400$")).toEqual(["r", undefined, 342]);
    expect(p("chirie 2 camere botanica pana la 400 euro")).toEqual(["r", undefined, 400]);
  });
});
