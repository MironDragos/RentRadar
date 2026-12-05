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
  check: {
    askLink:
      "Trimite-mi link-ul anunțului. Îl compar cu apartamente asemănătoare și îți spun dacă prețul e bun, corect sau prea mare.",
    badLink: "Nu recunosc link-ul. Trimite link-ul unui anunț de locuință din Chișinău.",
    checking: "Verific anunțul…",
    gone: "Anunțul nu mai e publicat.",
    notCovered: "Pot verifica doar locuințe din Chișinău.",
    unavailable: "Nu am putut deschide anunțul acum. Încearcă din nou peste câteva minute.",
  },
  card: {
    kind: { apartment: "Apartament", room: "Cameră", house: "Casă", duplex: "Duplex", townhouse: "Townhouse" },
    studio: "Garsonieră",
    rooms: ["cameră", "camere", "de camere"] as readonly [string, string, string],
    withRooms: "{kind} cu {n} {rooms}",
    floor: "etaj {f}",
    floorOf: "etaj {f}/{t}",
    land: "teren {n} ari",
    perM2: "€/m²",
    perMonth: "€/lună",
    perDay: "€/zi",
    similar: { apartments: "apartamentele asemănătoare", houses: "casele asemănătoare" },
    under: "Preț bun: cu {pct}% mai ieftin decât {what}",
    fair: "Preț corect: cam cât {what}",
    over: "Prea scump: cu {pct}% mai scump decât {what}",
    none: "Nu sunt destule anunțuri asemănătoare ca să compar prețul.",
    typical: "Prețul obișnuit: {price} ({n} {ads} {scope})",
    ads: ["anunț", "anunțuri", "de anunțuri"] as readonly [string, string, string],
    scope: { zone: "din aceeași zonă", "2km": "din apropiere", city: "din tot orașul" },
    postedToday: "Publicat azi",
    onMarket: "Pe piață de {n} {days}",
    days: ["zi", "zile", "de zile"] as readonly [string, string, string],
    droppedOnce: "ieftinit o dată (−{amount})",
    droppedN: "ieftinit de {n} {times} (−{amount})",
    times: ["dată", "ori", "de ori"] as readonly [string, string, string],
    copies: "Același apartament e postat de {n} {times}",
    wasCopy: "Link-ul tău e o copie: îți arăt primul anunț al aceluiași apartament.",
    groundFloor: "Etajul 1: de obicei cu 10–15% mai ieftin",
    topFloor: "Ultimul etaj: de obicei cu 10–15% mai ieftin",
    inactive: "Anunțul nu mai e publicat.",
    cheaper: "Asemănătoare și mai ieftine decât acesta:",
    estimate: "Estimare: anunțul e nou și nu e încă în baza noastră.",
    share: "Trimite cuiva",
    full: "Analiza completă",
    original: "Anunțul original",
  },
  signals: {
    suspicious_cheap: "Preț suspect de mic: de obicei e o greșeală sau o momeală.",
    reused_photos: "Pozele apar și în alt anunț.",
    cheap_new: "Anunț nou și mult mai ieftin decât cele asemănătoare: verifică-l cu atenție.",
    noAdvance: "Nu plăti niciodată avans înainte de vizionare.",
  },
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
