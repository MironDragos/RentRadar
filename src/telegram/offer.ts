// "Cât să oferi?": a price range to offer, the reasons, and a ready message
// for the seller that asks for a viewing (fake owners avoid meeting).
import type { CardRow } from "./card.js";
import { esc, num } from "./format.js";
import { fmt, plural, type Dict, type Lang } from "./i18n/index.js";
import { signalsOf } from "./signals.js";

/** Monthly rent and sales with a verdict, without a "suspiciously cheap" or "reused photos" signal. */
export function offerAllowed(r: CardRow): boolean {
  if (r.estimate || !r.active || !r.verdict) return false;
  if (r.offer_type !== "Vând" && r.offer_type !== "De închiriat lunar") return false;
  const s = signalsOf(r);
  return !s.includes("suspicious_cheap") && !s.includes("reused_photos");
}

export type OfferRange = { low: number; high: number; median: number; note: "over" | "fair" | "fairLong" | "under" };

/**
 * over: from 97% of the typical price to the typical price.
 * fair: 93–97% of the asked price; 90–97% after 60 days on the market.
 * under: 97–100% of the asked price ("don't push too hard").
 * Typical price = the similar listings' median (× m² for sales).
 * Rounded to 500 € (sale) or 10 € (rent).
 */
export function offerRange(r: CardRow): OfferRange | null {
  if (!r.verdict || r.sim_median === null) return null;
  const sale = r.offer_type === "Vând";
  if (sale && !r.m2) return null;
  const step = sale ? 500 : 10;
  const round = (v: number) => Math.round(v / step) * step;
  const median = sale ? r.sim_median * r.m2! : r.sim_median;
  if (r.verdict === "over") return { low: round(median * 0.97), high: round(median), median: round(median), note: "over" };
  if (r.verdict === "under") return { low: round(r.price * 0.97), high: round(r.price), median: round(median), note: "under" };
  const long = (r.days ?? 0) > 60;
  return { low: round(r.price * (long ? 0.9 : 0.93)), high: round(r.price * 0.97), median: round(median), note: long ? "fairLong" : "fair" };
}

/** The whole answer (Telegram HTML). The message for the seller is in <code>: one tap copies it. */
export function offerText(r: CardRow, d: Dict, lang: Lang): string | null {
  const o = offerRange(r);
  if (!o) return null;
  const rent = r.offer_type !== "Vând";
  const money = (v: number) => (rent ? `${num(v)} ${d.card.perMonth}` : `${num(v)} €`);
  const group = r.kind_group === "houses" ? "houses" : "apartments";

  const why: string[] = [fmt(d.offer.asked, { price: money(r.price) })];
  if (r.days !== null) why.push(fmt(d.card.onMarket, { n: r.days, days: plural(lang, r.days, d.card.days) }));
  if (r.drops > 0) {
    const amount = `${num(r.drop_total)} €`;
    why.push(r.drops === 1 ? fmt(d.card.droppedOnce, { amount })
      : fmt(d.card.droppedN, { n: r.drops, times: plural(lang, r.drops, d.card.times), amount }));
  }
  const scope = r.sim_scope ?? "city";
  why.push(fmt(d.offer.typical, { price: money(o.median), where: d.offer.where[scope] }));

  // The days on the market only help the buyer after two weeks.
  const long = r.days !== null && r.days >= 14;
  // Already a good price: naming the (higher) typical price would tell the seller to ask more.
  const templates = o.note === "under"
    ? (long ? d.offer.msgUnderLong : d.offer.msgUnder)
    : (long ? d.offer.msgLong : d.offer.msg);
  const msg = fmt(templates[group], {
    link: r.link, n: r.days ?? 0, days: plural(lang, r.days ?? 0, d.card.days),
    where: d.offer.where[scope], median: money(o.median), sum: money(o.low),
  });

  return [
    `<b>${fmt(d.offer.title, { low: money(o.low), high: money(o.high) })}</b>`,
    d.offer.note[o.note],
    `${d.offer.why}\n${why.map((x) => `• ${x[0]!.toUpperCase()}${x.slice(1)}`).join("\n")}`,
    `${d.offer.msgIntro}\n<code>${esc(msg)}</code>`,
  ].join("\n\n");
}
