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
    pickLang: "Limba botului:",
  },
  lang: { ro: "Română", ru: "Русский" },
  /** Sector names shown to the person; Romanian keeps the database names. */
  zoneNames: {} as Record<string, string>,
  menu: {
    check: "Verifică un preț",
    search: "Caută acum",
    budget: "Bugetul meu",
    watched: "Urmărite",
    switchLang: "Limba: RU",
    hint: "Alege din meniul de jos ce vrei să faci. Fiecare buton te duce pas cu pas.",
  },
  help:
    "RentRadar compară prețul fiecărei locuințe din Chișinău cu apartamente asemănătoare: " +
    "aceeași zonă, același număr de camere și o suprafață apropiată. " +
    "Așa afli dacă o ofertă e bună, corectă sau prea scumpă.\n\n" +
    "Tot ce poți face e în meniul de jos. Apeși un buton și botul te duce pas cu pas. " +
    "Limba o schimbi cu /limba.\n\n" +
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
    example: "Arată un exemplu",
    exampleNote: "Exemplu: așa arată verificarea unui anunț. Trimite link-ul tău și îl verific la fel.",
    tooMany: "Ai verificat multe anunțuri noi în ultima oră. Mai încearcă puțin mai târziu.",
  },
  card: {
    kind: { apartment: "Apartament", room: "Cameră", house: "Casă", duplex: "Duplex", townhouse: "Townhouse" },
    studio: "Garsonieră",
    rooms: ["cameră", "camere", "de camere"] as readonly [string, string, string],
    withRooms: "{kind} cu {n} {rooms}",
    floor: "etaj {f}",
    floorOf: "etaj {f}/{t}",
    land: "teren {n} ari",
    m2: "m²",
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
    onMarket: "Pe piață de {time}",
    days: ["zi", "zile", "de zile"] as readonly [string, string, string],
    /** {time} of onMarket and the seller messages: days under a year, then "peste N ani". */
    timeDays: "{n} {days}",
    timeYears: "peste {n} {years}",
    years: ["an", "ani", "de ani"] as readonly [string, string, string],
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
  search: {
    pickService: "Ce cauți?",
    svc: { r: "Chirie lunară", s: "Cumpărare apartament", h: "Cumpărare casă", d: "Chirie pe zi" },
    allCity: "tot Chișinăul",
    anyRooms: "oricâte camere",
    rooms4: "4+ camere",
    anyPrice: "orice preț",
    upTo: "până la {price}",
    intro:
      "Îți arăt doar ofertele cu preț bun: mai ieftine decât locuințele asemănătoare. " +
      "Poți alege zona, camerele și prețul, sau vezi direct ofertele.",
    zones: "Zone",
    rooms: "Camere",
    price: "Preț",
    show: "Arată ofertele ({n})",
    otherService: "Altceva",
    pickZones: "Alege zonele. Poți alege mai multe.",
    allCityBtn: "Tot orașul",
    done: "Gata",
    pickRooms: "Câte camere?",
    any: "Oricâte",
    pickPrice: "Până la cât?",
    anyPriceBtn: "Orice preț",
    found: "{n} {offers} cu preț bun, cele mai avantajoase primele:",
    offers: ["ofertă", "oferte", "de oferte"] as readonly [string, string, string],
    openHint: "Apasă pe număr ca să vezi oferta.",
    flagged: "⚠ = verifică-l cu atenție: vezi de ce pe cardul ofertei.",
    filters: "← Filtre",
    prev: "← Înapoi",
    more: "Mai multe →",
    site: "Vezi toate pe site",
    none: "Nu sunt oferte cu preț bun acum cu filtrele astea.",
    /** Short floor in result lines, so flats that differ only in floor can be told apart. */
    floor: "et. {f}",
    floorOf: "et. {f}/{t}",
    widenZone: "Tot orașul",
  },
  watch: {
    add: "♡ Urmărește",
    added: "♥ Urmărit",
    addedToast: "Îți scriu când se ieftinește sau când nu mai e publicat.",
    removedToast: "Nu-l mai urmărești.",
    limit: "Poți urmări cel mult 20 de apartamente. Scoate unul din „Urmărite”.",
    title: "Apartamentele pe care le urmărești:",
    listHint: "Apasă pe număr ca să vezi cardul. Îți scriu când unul se ieftinește sau nu mai e publicat.",
    empty:
      "Nu urmărești încă niciun apartament. Pe cardul unui anunț apasă „♡ Urmărește” " +
      "și îți scriu când se ieftinește sau când nu mai e publicat.",
    since: "{diff} de când urmărești",
    same: "același preț",
    verdict: { under: "Preț bun", fair: "Preț corect", over: "Prea scump" },
    notSeen: "nu mai apare pe site, verific",
    remove: "Scoate",
    dropped: "S-a ieftinit apartamentul urmărit: {old} → {now} (−{diff})",
    gone: "Apartamentul urmărit nu mai e publicat.",
  },
  offer: {
    button: "Cât să oferi?",
    title: "Cât să oferi: {low} – {high}",
    note: {
      over: "Cere mai mult decât locuințele asemănătoare, așa că poți porni de la prețul lor obișnuit.",
      fair: "Prețul e cam cât al celor asemănătoare: o reducere mică e de obicei acceptată.",
      fairLong:
        "Prețul e cam cât al celor asemănătoare, dar anunțul e pe piață de mult: " +
        "proprietarul e de obicei mai deschis la o reducere.",
      under: "Prețul e deja bun: nu negocia mult, altfel îl ia altcineva.",
    },
    why: "De ce:",
    asked: "Prețul cerut: {price}",
    typical: "Prețul obișnuit al celor asemănătoare {where}: {price}",
    where: { zone: "din zonă", "2km": "din apropiere", city: "din oraș" },
    msgIntro: "Mesaj gata de trimis proprietarului (apasă pe el ca să-l copiezi):",
    msg: {
      apartments:
        "Bună ziua! Mă interesează apartamentul: {link}. Apartamente asemănătoare {where} sunt în jur de {median}. " +
        "Aș putea oferi {sum}. Când l-aș putea vedea?",
      houses:
        "Bună ziua! Mă interesează casa: {link}. Case asemănătoare {where} sunt în jur de {median}. " +
        "Aș putea oferi {sum}. Când aș putea s-o văd?",
    },
    msgLong: {
      apartments:
        "Bună ziua! Mă interesează apartamentul: {link}. Văd că e pe piață de {time}, " +
        "iar apartamente asemănătoare {where} sunt în jur de {median}. Aș putea oferi {sum}. Când l-aș putea vedea?",
      houses:
        "Bună ziua! Mă interesează casa: {link}. Văd că e pe piață de {time}, " +
        "iar case asemănătoare {where} sunt în jur de {median}. Aș putea oferi {sum}. Când aș putea s-o văd?",
    },
    /** Already a good price: the message doesn't name the (higher) typical price to the seller. */
    msgUnder: {
      apartments: "Bună ziua! Mă interesează apartamentul: {link}. Aș putea oferi {sum}. Când l-aș putea vedea?",
      houses: "Bună ziua! Mă interesează casa: {link}. Aș putea oferi {sum}. Când aș putea s-o văd?",
    },
    msgUnderLong: {
      apartments:
        "Bună ziua! Mă interesează apartamentul: {link}. Văd că e pe piață de {time}. Aș putea oferi {sum}. Când l-aș putea vedea?",
      houses:
        "Bună ziua! Mă interesează casa: {link}. Văd că e pe piață de {time}. Aș putea oferi {sum}. Când aș putea s-o văd?",
    },
  },
  budget: {
    pickService: "Pentru ce e bugetul?",
    pickBudget: "Care e bugetul?",
    pickBudgetTyped: "Care e bugetul? Alege mai jos sau scrie suma, de exemplu 450.",
    badAmount: "Scrie suma în euro, de exemplu 450.",
    intro: "Unde găsești oferte cu bugetul ăsta, pe sectoare.",
    trendNote: "Tendința arată cum s-au schimbat prețurile în ultimele 30 de zile.",
    size: "{m2} m² în medie",
    counts: "{n} {offers}, {good} cu preț bun",
    stable: "prețuri stabile",
    up: "+{pct}%, se scumpește",
    down: "−{pct}%, se ieftinește",
    hint: "Apasă pe un sector ca să vezi ofertele cu preț bun de acolo.",
    none: "Cu bugetul ăsta nu sunt destule oferte acum.",
    more: "Mărește bugetul",
    change: "← Schimbă bugetul",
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
