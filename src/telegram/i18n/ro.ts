/**
 * Romanian bot text. ru.ts must have the same keys (TypeScript checks it). HTML mode: no raw < > &.
 * Style (owner, 2026-12-05): say what RentRadar is for and what the person gets, in whole, calm
 * sentences and everyday words ("bună, corectă sau prea scumpă", not "sub/peste piață").
 * Don't list the functions one by one; the menu shows them.
 */
export const ro = {
  start: {
    greeting:
      "RentRadar compară prețul fiecărei locuințe din Chișinău cu apartamente asemănătoare. " +
      "Așa vezi dacă o ofertă e bună, corectă sau prea scumpă, și găsești cele mai avantajoase oferte de pe piață.\n\n" +
      "În meniul de jos găsești tot ce poți face, fie că închiriezi, cumperi sau doar vrei să știi cum stă piața. " +
      "Fiecare buton te duce pas cu pas, fără comenzi de scris.",
    langPicked: "Limba e setată: română. Alege din meniul de jos ce vrei să faci.",
  },
  lang: { ro: "Română", ru: "Русский" },
  menu: {
    check: "Verifică un preț",
    search: "Caută acum",
    budget: "Bugetul meu",
    watched: "Urmărite",
    switchLang: "Limba: RU",
    soon: "Partea asta a botului e încă în lucru. Până e gata, găsești ofertele avantajoase pe site: {url}",
    hint: "Alege din meniul de jos ce vrei să faci. Fiecare buton te duce pas cu pas.",
  },
  help:
    "RentRadar compară prețul fiecărei locuințe din Chișinău cu apartamente asemănătoare: " +
    "aceeași zonă, același număr de camere și o suprafață apropiată. " +
    "Așa afli dacă o ofertă e bună, corectă sau prea scumpă.\n\n" +
    "Tot ce poți face e în meniul de jos. Apeși un buton și botul te duce pas cu pas.\n\n" +
    "Toate ofertele și cum stă piața găsești și pe site: {url}",
  oldButton: "Butonul ăsta e dintr-o versiune mai veche a botului. Folosește meniul de jos.",
  error: "Ceva n-a mers. Încearcă din nou peste câteva secunde.",
  commands: [
    { command: "start", description: "Pornește botul" },
    { command: "verifica", description: "Verifică prețul unei oferte" },
    { command: "cauta", description: "Caută cele mai avantajoase oferte" },
    { command: "buget", description: "Vezi ce poți găsi cu bugetul tău" },
    { command: "urmarite", description: "Apartamentele pe care le urmărești" },
    { command: "limba", description: "Schimbă limba" },
    { command: "ajutor", description: "Cum funcționează" },
  ],
  /** Shown in an empty chat, before Start (max 512 chars). */
  description:
    "RentRadar compară prețul fiecărei locuințe din Chișinău cu apartamente asemănătoare. " +
    "Așa vezi dacă o ofertă e bună, corectă sau prea scumpă, și găsești cele mai avantajoase oferte de pe piață.\n\n" +
    "Apasă Start: totul merge din butoane, pas cu pas.",
  /** Profile and shared links (max 120 chars). */
  shortDescription: "Vezi dacă o locuință din Chișinău are un preț bun, corect sau prea mare și găsește cele mai bune oferte.",
  announce:
    "Botul RentRadar s-a schimbat și nu mai trimite alerte.\n\n" +
    "Acum poți verifica orice ofertă din Chișinău și vezi dacă prețul e bun, corect sau prea mare, " +
    "comparat cu apartamente asemănătoare. Tot ce poți face e în meniul de jos, pas cu pas.",
  stats: {
    title: "Statistici bot",
    users: "Utilizatori: {total} · noi în 7 zile: {new7} · activi în 7 zile: {active7}",
    bySource: "Surse:",
    uses: "Folosire în 7 zile:",
    none: "nimic încă",
    checks: "Verificări în 7 zile: {n} · în baza noastră: {inDb} · cu semnal de atenție: {warned}",
    watches: "Urmăriri active: {n}",
    direct: "direct",
  },
};
export type Dict = typeof ro;
