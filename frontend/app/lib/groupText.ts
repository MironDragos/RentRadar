/**
 * A short text about a listing, ready to paste in Facebook / Telegram rental groups.
 * Plain facts and the 999.md link: no site name, no exclamation marks, no em dashes.
 */
import { DICTS, type Lang } from "./i18n";
import { num } from "./format";
import { facts, isSale, per, place } from "./text";

export type GroupTextListing = {
  offer_type: string; property_kind: string; rooms?: number | null; studio?: boolean | null;
  m2?: number | null; land_area?: number | null; zone?: string | null; street?: string | null; city?: string | null;
  price: number; sim_median?: number | null; link?: string | null;
};

const OFFER: Record<Lang, Record<string, string>> = {
  ro: { "Vând": "De vânzare", "De închiriat lunar": "Chirie", "De închiriat pe zi": "Chirie pe zi" },
  ru: { "Vând": "Продаётся", "De închiriat lunar": "Аренда", "De închiriat pe zi": "Посуточно" },
};
const WORDS: Record<Lang, { price: string; usual: string }> = {
  ro: { price: "Preț", usual: "anunțuri similare: de obicei ~{x}" },
  ru: { price: "Цена", usual: "похожие: обычно ~{x}" },
};

/** What similar listings usually ask: the median rent, or for a sale the median €/m² × m², rounded. */
export function usualPrice(x: GroupTextListing): number | null {
  if (x.sim_median == null) return null;
  if (!isSale(x.offer_type)) return Math.round(x.sim_median / 10) * 10;
  return x.m2 ? Math.round((x.sim_median * x.m2) / 1000) * 1000 : null;
}

export function groupText(lang: Lang, x: GroupTextListing): string {
  const t = DICTS[lang];
  const suffix = per(t, x.offer_type);
  const money = (n: number) => `${num(n)} €${suffix}`;
  const what = facts(lang, t, x).replaceAll(" · ", ", ");
  const where = place(lang, t, x);
  const usual = usualPrice(x);
  const price = `${WORDS[lang].price}: ${money(x.price)}` +
    (usual ? ` (${WORDS[lang].usual.replace("{x}", money(usual))})` : "");
  const link = x.link ? (lang === "ru" ? x.link.replace("999.md/ro/", "999.md/ru/") : x.link) : "";
  const head = [OFFER[lang][x.offer_type] ?? "", what].filter(Boolean).join(": ");
  return [head, where, price, link]
    .filter(Boolean).join("\n")
    // Thin and normal no-break spaces read badly in some apps: plain spaces.
    .replace(/[  ]/g, " ");
}
