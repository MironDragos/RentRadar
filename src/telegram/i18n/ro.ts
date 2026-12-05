/** Romanian bot text. ru.ts must have the same keys (TypeScript checks it). HTML mode: no raw < > &. */
export const ro = {
  start: {
    greeting:
      "Salut! Te ajut să nu plătești prea mult pentru o locuință în Chișinău.\n\n" +
      "• Trimite-mi un link de pe 999.md și îți spun dacă prețul e bun.\n" +
      "• Sau caută direct ofertele care sunt sub prețul pieței.",
    langPicked: "Gata, vorbim în română. Alege din meniul de jos.",
  },
  lang: { ro: "Română", ru: "Русский" },
  menu: {
    check: "Verifică un preț",
    search: "Caută acum",
    watched: "Urmărite",
    switchLang: "Limba: RU",
    soon: "Funcția asta vine în curând. Până atunci, toate ofertele sunt pe site: {url}",
    hint: "Alege din meniul de jos.",
  },
  help:
    "RentRadar verifică anunțurile de locuințe din Chișinău de pe 999.md și îți spune dacă prețul e bun, " +
    "comparat cu anunțurile asemănătoare (aceeași zonă, aceleași camere, suprafață apropiată).\n\n" +
    "/verifica – verifică prețul unui anunț\n/cauta – ofertele sub prețul pieței\n" +
    "/urmarite – apartamentele pe care le urmărești\n/limba – schimbă limba\n\n" +
    "Site: {url}",
  oldButton: "Butonul ăsta nu mai e activ. Folosește meniul de jos.",
  error: "Ceva n-a mers, încearcă din nou.",
  commands: [
    { command: "start", description: "Pornește botul" },
    { command: "verifica", description: "Verifică prețul unui anunț" },
    { command: "cauta", description: "Caută oferte sub prețul pieței" },
    { command: "urmarite", description: "Apartamentele urmărite" },
    { command: "limba", description: "Schimbă limba" },
    { command: "ajutor", description: "Cum funcționează" },
  ],
  /** Shown in an empty chat, before Start (max 512 chars). */
  description:
    "Îți spun dacă prețul unei locuințe din Chișinău e bun.\n\n" +
    "Trimite-mi un link de pe 999.md: îl compar cu anunțurile asemănătoare, " +
    "îți arăt cât e pe piață, dacă s-a ieftinit și dacă e postat de mai multe ori. " +
    "Sau caută direct ofertele sub prețul pieței.",
  /** Profile and shared links (max 120 chars). */
  shortDescription: "E bun prețul? Trimite un link de pe 999.md și îți spun. Chirii și vânzări în Chișinău.",
  announce:
    "Botul RentRadar s-a schimbat.\n\n" +
    "Nu mai trimit alerte. De acum:\n" +
    "• trimite-mi orice link de pe 999.md și îți spun dacă prețul e bun;\n" +
    "• caută ofertele sub prețul pieței, cu câteva butoane.\n\n" +
    "Totul e gratuit. Alege din meniul de jos.",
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
