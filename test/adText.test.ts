// What the public API may repeat from an ad (src/scraper/adText.ts).
import { describe, it, expect } from "vitest";
import { adText, conditionsIn, publicText } from "../src/scraper/adText.js";

describe("publicText", () => {
  it.each([
    "069123456", "069 123 456", "0 69 12 34 56", "(069) 12-34-56", "69-123-456", "+373 69 123 456", "+373(0)69123456",
    "00373 69 123 456", "37369123456", "373 079 123 456", "022 12 34 56", "022-123-456", "22 12 34 56", "+40 721 234 567",
    "+7 (912) 345-67-89", "0️⃣6️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣", "069.123.456", "069*123*456", "tel. 12-34-56", "тел: 123456", "Viber 123 456",
  ])("removes the phone number %s", (phone) => {
    expect(publicText(`Sunați ${phone} oricând`)).not.toMatch(/\d/);
  });

  it("removes several numbers in a row, and one after a price", () => {
    expect(publicText("350 € 069123456, 079654321 / 068 111 222")).toMatch(/^350 €[ ,/]*$/);
    expect(publicText("Etaj 7, 069123456")).toBe("Etaj 7,");
  });

  it("removes links, emails, handles and the source's name", () => {
    expect(publicText("Scrie la ion.pop@mail.ru sau @ion_pop, t.me/ionpop, https://x.com/a?b=1 www.site.md ok")).toBe("Scrie la sau , ok");
    expect(publicText("Anunț de pe 999.md, 999 md, на 999, Simpals")).not.toMatch(/999|simpals/i);
  });

  it("keeps prices, dates, sizes and floors", () => {
    for (const s of [
      "Preț 999 € sau 999 euro", "350-400 € pe lună", "Liber din 12.01.2027", "Liber 01.02.2027-01.09.2027",
      "65 m2, etaj 7/9, 2 camere", "Anul 2024, 20 000 lei", "Str. Ismail 98/3, ap. 12",
    ]) expect(publicText(s)).toBe(s);
  });
});

describe("conditionsIn", () => {
  const none = { children: null, pets: null, deposit: null, term: null };

  it("quotes Romanian conditions", () => {
    expect(conditionsIn("Apartament cald. Fără copii și animale! Gaj: 300 €\nPe termen lung, minim 6 luni.")).toEqual({
      children: ["Fără copii și animale!"], pets: ["Fără copii și animale!"], deposit: ["Gaj: 300 €"], term: ["Pe termen lung, minim 6 luni."],
    });
  });

  it("quotes Russian conditions", () => {
    expect(conditionsIn("Можно с детьми. Без животных.\nЗалог 1 месяц\nНа длительный срок")).toEqual({
      children: ["Можно с детьми."], pets: ["Без животных."], deposit: ["Залог 1 месяц"], term: ["На длительный срок"],
    });
    expect(conditionsIn("Сдаю от 6 месяцев").term).toEqual(["Сдаю от 6 месяцев"]);
  });

  it("isn't fooled by playgrounds, garages, luggage or которая", () => {
    expect(conditionsIn("Teren de joacă pentru copii, garaj, loc de bagaj\nДетская площадка, квартира, которая рядом\nGrădiniță de copii")).toEqual(none);
    expect(conditionsIn("Teren de joacă pentru copii, dar fără copii mici").children).toHaveLength(1);
  });

  it("tells a deposit from «we guarantee» and a contract from «by agreement»", () => {
    expect(conditionsIn("Мы гарантируем безопасность\nТорг по договоренности")).toEqual(none);
    expect(conditionsIn("Гарантия 500 €\nПо договору")).toMatchObject({ deposit: ["Гарантия 500 €"], term: ["По договору"] });
  });

  it("cuts a very long sentence around the match", () => {
    const [q] = conditionsIn(`${"foarte frumos ".repeat(40)}fără animale ${"aproape de parc ".repeat(40)}`).pets!;
    expect(q!.length).toBeLessThanOrEqual(202);
    expect(q).toContain("fără animale");
  });
});

describe("adText", () => {
  it("reads every language, form fields too, and says null without a description", () => {
    const groups = [{ title: "Caracteristici", controls: [{ title: "Animale", feature: { value: { translated: "Nu se acceptă" } } }] }];
    const r = adText({ groups, body: { value: { ro: "Gaj o lună", ru: "Залог месяц" } } });
    expect(r.description).toBe("Gaj o lună\nЗалог месяц");
    expect(r.conditions).toMatchObject({ pets: ["Animale: Nu se acceptă"], deposit: ["Gaj o lună", "Залог месяц"] });
    expect(adText({}).description).toBeNull();
  });

  it("gives a text repeated per language once", () => {
    expect(adText({ body: { value: { ro: "Cald", ru: "Тепло", translated: "Cald" } } }).description).toBe("Cald\nТепло");
  });

  it("finds a long text the page streams apart from the ad", () => {
    const long = "Fără animale, căldură \"autonomă\".\nGaj 300 €";
    const push = (s: string) => `<script>self.__next_f.push([1,${JSON.stringify(s)}])</script>`;
    const html = push(`1:["$","p"]\n187:T3,abc87:T${Buffer.byteLength(long).toString(16)},`) + push(`${long}88:["$","div"]`);
    const ad = { body: { value: { ro: "$87", ru: "$99" } } };
    expect(adText(ad, html)).toMatchObject({ description: long, conditions: { deposit: ["Gaj 300 €"] } });
    expect(adText(ad).description).toBeNull();
  });
});
