// Bot languages. Same helpers as frontend/app/lib/i18n, for the bot's own dictionaries.
import { ro, type Dict } from "./ro.js";
import { ru } from "./ru.js";

export type Lang = "ro" | "ru";
export type { Dict };

const DICTS: Record<Lang, Dict> = { ro, ru };

/** The dictionary for a language; no language yet (v1 users) means Romanian. */
export const t = (lang: Lang | null | undefined): Dict => DICTS[lang === "ru" ? "ru" : "ro"];

export const isLang = (s: unknown): s is Lang => s === "ro" || s === "ru";

/** Telegram's language_code ("ru", "uk", "be-BY", ...) -> the language we start in. */
export function langFromTelegram(code: string | undefined): Lang {
  const base = (code ?? "").toLowerCase().split("-")[0];
  return base === "ru" || base === "uk" || base === "be" ? "ru" : "ro";
}

/** A sector's name as the person reads it: Cyrillic in Russian when we know it, else as it is. */
export function zoneName(zone: string | null, d: Dict): string | null {
  if (!zone) return null;
  return d.zoneNames[zone] ?? zone;
}

/** Fills {name} placeholders: fmt("{n} anunțuri", { n: 3 }). */
export function fmt(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Romanian/Russian plural forms: [one, few, many]. Romanian uses "de" from 20. */
export function plural(lang: Lang, n: number, forms: readonly string[]): string {
  const a = Math.abs(n);
  if (lang === "ru") {
    const m10 = a % 10, m100 = a % 100;
    if (m10 === 1 && m100 !== 11) return forms[0]!;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1]!;
    return forms[2]!;
  }
  if (a === 1) return forms[0]!;
  const m100 = a % 100;
  return a === 0 || (m100 >= 1 && m100 <= 19) ? forms[1]! : forms[2]!;
}
