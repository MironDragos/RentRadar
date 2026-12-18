// Post texts for the Facebook Page and groups. Romanian, plain: no exclamation marks,
// no em dashes, never the source site's name (links go to our listing pages).
import type { FbGroup } from "./groups.js";
import { trackedUrl } from "./links.js";
import type { Pick } from "./pick.js";

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** The usual rent of similar flats, rounded to 10 €. */
export const usual = (p: Pick) => Math.round(p.sim_median / 10) * 10;

/** "garsonieră" / "1 cameră" / "2 camere" */
export const roomsWord = (p: Pick) =>
  p.studio || p.rooms === 0 ? "garsonieră" : p.rooms === 1 ? "1 cameră" : `${p.rooms} camere`;

/** "350 €/lună pentru 2 camere, 54 m² în Botanica, de obicei ~450 €." */
export const shockLine = (p: Pick) =>
  `${num(p.price)} €/lună pentru ${roomsWord(p)}, ${num(p.m2)} m² în ${p.zone}, de obicei ~${num(usual(p))} €.`;

const street = (s: string | null) =>
  s ? `Str. ${s.replace(/(^|[\s\-.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())}` : "";

/** "Str. Dacia, etajul 4 din 9, bloc nou, cu 22% sub prețul obișnuit." */
export function detailsLine(p: Pick): string {
  const floor = p.floor === null ? "" : p.floor === 0 ? "parter"
    : p.total_floors ? `etajul ${p.floor} din ${p.total_floors}` : `etajul ${p.floor}`;
  const building = !p.housing_type ? "" : /^Construc/i.test(p.housing_type) ? "bloc nou" : "bloc vechi";
  const pct = `cu ${Math.round(Math.abs(p.sim_diff_pct))}% sub prețul obișnuit`;
  return `${[street(p.street), floor, building, pct].filter(Boolean).join(", ")}.`;
}

/** "• Centru, 1 cameră, 40 m²: 380 €/lună (de obicei ~470 €)" */
export const bullet = (p: Pick) =>
  `• ${p.zone}, ${roomsWord(p)}, ${num(p.m2)} m²: ${num(p.price)} €/lună (de obicei ~${num(usual(p))} €)`;

export const LINKS_LINE = "Linkurile sunt în primul comentariu, verificate azi dimineață.";
/** The Page posts offers Monday to Friday (never "zilnic"). */
export const FOLLOW_LINE = "În zilele lucrătoare punem pe pagină chiriile care ies sub prețul zonei.";
/** The comment invitation every post ends with (the offers post, piata, sfat). */
export const COMMENT_CTA = "Căutați chirie? Scrieți în comentarii zona, câte camere vă trebuie și bugetul, iar noi vă răspundem cu variante.";
/** Its Russian half, in the posts' one Russian line. */
export const RU_CTA = "Напишите в комментариях район, комнаты и бюджет.";
export const RU_LINE = `Ссылки в первом комментарии. ${RU_CTA}`;
export const RU_COMMENT = "Все объявления проверены сегодня утром.";

const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const hashtags = (picks: Pick[]) =>
  ["#chirie", "#chisinau", "#apartamente", ...[...new Set(picks.map((p) => `#${slug(p.zone)}`))]].join(" ");

/**
 * links: false for an offers post without a links comment (the Page's Friday post): no
 * "links in the first comment" line, and the Russian line is only the invitation.
 */
export type TextOptions = { followLine: boolean; hashtags: boolean; links?: boolean };

/** The post: shock line, its details, two bullets, the fixed lines, the comment invitation, RU line, hashtags. */
export function postText(shock: Pick, others: Pick[], o: TextOptions = { followLine: true, hashtags: true }): string {
  const all = [shock, ...others];
  return [
    shockLine(shock), detailsLine(shock), "",
    ...others.map(bullet), ...(others.length ? [""] : []),
    ...(o.links === false ? [] : [LINKS_LINE]), ...(o.followLine ? [FOLLOW_LINE] : []), "",
    COMMENT_CTA,
    o.links === false ? RU_CTA : RU_LINE,
    ...(o.hashtags ? ["", hashtags(all)] : []),
  ].join("\n");
}

/** The first comment: the tracked links (src ends in -<variant> when given), then the RU line. */
export function commentText(picks: Pick[], where: string, day: string, variant?: string | null): string {
  return [
    ...picks.map((p, i) => `${i + 1}. ${p.zone}, ${roomsWord(p)}, ${num(p.price)} €/lună: ${trackedUrl(p.id, where, day, variant)}`),
    "", RU_COMMENT,
  ].join("\n");
}

/** Text options a group allows. */
export const groupOptions = (g: FbGroup): TextOptions => ({ followLine: g.allowFollowLine, hashtags: g.allowHashtags });

/** Checks the rules every generated text must keep; returns the broken ones. */
export function textProblems(s: string): string[] {
  const out: string[] = [];
  if (s.includes("!")) out.push("exclamation mark");
  if (s.includes("—")) out.push("em dash");
  if (/999/.test(s.replace(/https?:\/\/\S+/g, ""))) out.push("mentions 999");
  return out;
}
