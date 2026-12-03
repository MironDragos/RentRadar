"use client";

import Link from "next/link";
import type { CardItem } from "../lib/api";
import { eur, eurM2 } from "../lib/format";
import { useT } from "../lib/i18n/client";
import { facts, isSale, per, place } from "../lib/text";
import { verdictOf } from "../lib/verdict";
import PhotoOrPlaceholder from "./PhotoOrPlaceholder";
import SaveButton from "./SaveButton";
import { Beads, GapBadge } from "./Verdict";

/**
 * One listing. Three levels only: the price (with its verdict badge), the key
 * facts, then muted place. "tile" for grids, "row" for the search list.
 */
export default function ListingCard({ item, variant = "tile", priority = false, highlight = false, extra, onHover }: {
  item: CardItem; variant?: "tile" | "row"; priority?: boolean; highlight?: boolean; extra?: React.ReactNode;
  onHover?: (id: number | null) => void;
}) {
  const { lang, t, href } = useT();
  const v = verdictOf(lang, t, item);
  const what = facts(lang, t, item);
  const where = place(lang, t, item);
  const link = href(`/anunt/${item.id}`);
  const price = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className={`price money ${variant === "row" ? "text-[26px]" : "text-[23px]"} ${item.active ? "" : "text-ink-3 line-through"}`}>
        {eur(item.price)}<small>{per(t, item.offer_type)}</small>
        {isSale(item.offer_type) && item.price_per_m2 && variant === "row" ? <small className="ml-2">{eurM2(item.price_per_m2)}</small> : null}
      </p>
      <GapBadge v={v} />
    </div>
  );
  const body = (
    <>
      {price}
      <Link href={link} className="mt-0.5 block font-bold no-underline after:absolute after:inset-0 hover:underline">{what}</Link>
      {where && <p className="text-[15px] text-ink-2">{where}</p>}
      {extra}
      {v && variant === "row" && (
        <p className={`mt-2 hidden text-[15px] sm:block ${v.level === "under" ? "[&_b]:text-tei" : v.level === "over" ? "[&_b]:text-over" : ""}`}>
          <b>{v.label}.</b> {v.sentence}.
        </p>
      )}
      {v && <div className="mt-1.5"><Beads v={v} /></div>}
    </>
  );

  if (variant === "row") {
    return (
      <article
        onMouseEnter={() => onHover?.(item.id)} onMouseLeave={() => onHover?.(null)}
        id={`r${item.id}`}
        className={`relative grid grid-cols-[120px_1fr] gap-4 rounded-[14px] border bg-sheet p-3 sm:grid-cols-[200px_1fr] sm:p-3.5 ${
          highlight ? "border-tei shadow-[0_0_0_1px_var(--tei)]" : "border-rule hover:border-tei"}`}>
        <div className="relative self-start overflow-hidden rounded-[9px]">
          <PhotoOrPlaceholder file={item.thumb} alt={what} className="aspect-[4/3] w-full" priority={priority} />
        </div>
        <div className="min-w-0 pr-9">{body}</div>
        <div className="absolute right-2 top-2"><SaveButton id={item.id} /></div>
      </article>
    );
  }
  return (
    <article className="relative flex flex-col overflow-hidden rounded-[14px] border border-rule bg-sheet hover:border-tei">
      <PhotoOrPlaceholder file={item.thumb} alt={what} className="aspect-[4/3] w-full" priority={priority} />
      <div className="absolute right-2 top-2"><SaveButton id={item.id} overlay /></div>
      <div className="flex flex-1 flex-col px-3.5 pb-3.5 pt-3">{body}</div>
    </article>
  );
}
