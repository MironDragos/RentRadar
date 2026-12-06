// Automatic language: the bot answers in the language a person writes in, until they
// choose one themselves (a language button). Romanian → Russian on the first message
// that is mostly Cyrillic; Russian → Romanian only after 2 Romanian messages in a row,
// since Russian speakers in Chișinău often type Romanian words in Latin letters.
import type { Lang } from "./i18n/index.js";

/** Letters needed before a message counts as written in a language. */
const MIN_LETTERS = 5;

/** Words only Romanian has, without diacritics (people often type without them). */
const RO_WORDS = new RegExp(
  "(?<![a-z])(vreau|caut|camere|camera|chirie|inchiriez|apartament\\w*|garsonier\\w*|bun[aă]|multumesc|" +
  "pret|vand|cumpar|unde|sunt|este|pentru|si|sau|zona|ieftin\\w*|cat)(?![a-z])",
  "i",
);

/** "ru" for mostly Cyrillic text, "ro" for Romanian (diacritics or Romanian words), else null. */
export function writtenIn(text: string): Lang | null {
  const cyr = (text.match(/[а-яё]/gi) ?? []).length;
  const lat = (text.match(/[a-zăâîșțşţ]/gi) ?? []).length;
  if (cyr >= MIN_LETTERS && cyr > lat) return "ru";
  if (lat >= MIN_LETTERS && lat > cyr && (/[ăâîșțşţ]/i.test(text) || RO_WORDS.test(text))) return "ro";
  return null;
}

export type LangState = { lang: Lang; chosen: boolean; roStreak: number };

/**
 * What a message changes: the language to switch to (or null), and the new count of
 * Romanian messages in a row. Nothing changes after an explicit choice.
 */
export function nextLang(s: LangState, text: string): { switchTo: Lang | null; roStreak: number } {
  if (s.chosen) return { switchTo: null, roStreak: 0 };
  const w = writtenIn(text);
  if (s.lang === "ro") return { switchTo: w === "ru" ? "ru" : null, roStreak: 0 };
  if (w !== "ro") return { switchTo: null, roStreak: 0 };
  return s.roStreak + 1 >= 2 ? { switchTo: "ro", roStreak: 0 } : { switchTo: null, roStreak: s.roStreak + 1 };
}
