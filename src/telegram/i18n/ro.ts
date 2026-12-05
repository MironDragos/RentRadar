/** Romanian bot text. ru.ts must have the same keys (TypeScript checks it). HTML mode: no raw < > &. */
export const ro = {
  start: {
    greeting:
      "Trimite-mi un link de pe 999.md. Îți spun dacă prețul e sub, la sau peste cel al anunțurilor asemănătoare din Chișinău.\n\n" +
      "Sau apasă „Caută acum” ca să vezi doar anunțurile sub prețul pieței.",
    langPicked: "Limba: română.",
  },
  lang: { ro: "Română", ru: "Русский" },
  menu: {
    check: "Verifică un preț",
    search: "Caută acum",
    watched: "Urmărite",
    switchLang: "Limba: RU",
    soon: "Nu e gata încă. Deocamdată, anunțurile sub prețul pieței sunt pe site: {url}",
    hint: "Folosește butoanele de jos.",
  },
  help:
    "• Verifică un preț: trimiți un link de pe 999.md și îți spun dacă prețul e sub, la sau peste piață.\n" +
    "• Caută acum: doar anunțurile sub prețul pieței.\n" +
    "• Urmărite: apartamentele salvate. Îți scriu când se ieftinesc sau dispar.\n\n" +
    "Compar fiecare anunț cu altele din aceeași zonă, cu același număr de camere și o suprafață apropiată.\n\n" +
    "Site: {url}",
  oldButton: "Butonul ăsta nu mai funcționează. Folosește butoanele de jos.",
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
    "Trimite un link de pe 999.md și îți spun dacă prețul e sub, la sau peste cel al anunțurilor asemănătoare din Chișinău.\n\n" +
    "Vezi și de câte zile e anunțul pe piață, dacă s-a ieftinit și dacă e postat de mai multe ori.",
  /** Profile and shared links (max 120 chars). */
  shortDescription: "Prețul unui anunț de pe 999.md, comparat cu anunțuri asemănătoare din Chișinău.",
  announce:
    "Botul s-a schimbat: nu mai trimite alerte.\n\n" +
    "Acum:\n" +
    "• trimiți un link de pe 999.md și îți spun dacă prețul e sub, la sau peste piață;\n" +
    "• cauți doar anunțurile sub prețul pieței.\n\n" +
    "Butoanele sunt mai jos.",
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
