/** Language helpers shared by server and client code. */
import { ro, type Dict } from "./ro";
import { ru } from "./ru";

export type Lang = "ro" | "ru";
export type { Dict };

export const DICTS: Record<Lang, Dict> = { ro, ru };

export const dict = (lang: Lang): Dict => DICTS[lang];

/** "/cauta?tip=chirie" → "/ru/cauta?tip=chirie" for Russian; unchanged for Romanian. */
export function localize(lang: Lang, href: string): string {
  if (lang !== "ru" || !href.startsWith("/") || href.startsWith("/ru/") || href === "/ru") return href;
  if (href === "/") return "/ru";
  if (href.startsWith("/?")) return `/ru${href.slice(1)}`;
  return `/ru${href}`;
}

/** The page path without the /ru prefix. */
export function stripLang(path: string): string {
  if (path === "/ru") return "/";
  return path.startsWith("/ru/") ? path.slice(3) : path;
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
  return a === 0 || (a % 100 >= 1 && a % 100 <= 19) ? forms[1]! : forms[2]!;
}
