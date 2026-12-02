import Link from "next/link";
import type { CardItem } from "../lib/api";
import { eur, eurM2, listingLine, pct, relDate } from "../lib/format";
import Badge from "./Badge";
import PriceMeter from "./PriceMeter";
import PhotoOrPlaceholder from "./PhotoOrPlaceholder";
import SaveButton from "./SaveButton";

/** Smaller gaps under the average are noise, not a deal. */
export const MIN_DISCOUNT_BADGE = 5;

const PER: Record<string, string> = { "De închiriat lunar": "/lună", "De închiriat pe zi": "/zi" };

export function priceSuffix(offer: string) {
  return PER[offer] ?? "";
}

/** Small factual signals on a listing: drop, discount, reposts, new, retired. */
export function signals(x: CardItem, opts: { discount?: boolean } = {}) {
  const out: { tone: "drop" | "plain" | "rent"; text: string; title?: string }[] = [];
  if (x.last_drop_amount && x.last_drop_amount > 0) {
    out.push({ tone: "drop", text: `↓ ${eur(x.last_drop_amount)} ${relDate(x.last_drop_date)}`.trim() });
  }
  if (opts.discount === true && x.discount_pct !== null && x.discount_pct >= MIN_DISCOUNT_BADGE) {
    out.push({
      tone: "drop",
      text: `${pct(x.discount_pct)} sub media zonei`,
      title: x.zone_avg_price_m2 ? `Media anunțurilor asemănătoare: ${eurM2(x.zone_avg_price_m2)}` : undefined,
    });
  }
  if (x.first_seen && relDate(x.first_seen) === "azi") out.push({ tone: "rent", text: "Nou azi" });
  if (x.repost_count > 0) out.push({ tone: "plain", text: x.repost_count === 1 ? "Republicat o dată" : `Republicat de ${x.repost_count} ori` });
  if (!x.active) out.push({ tone: "plain", text: "Retras" });
  return out;
}

function Pin() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path d="M12 22s7-6.3 7-12a7 7 0 1 0-14 0c0 5.7 7 12 7 12z" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="10" r="2.5" fill="currentColor" />
    </svg>
  );
}

export default function ListingCard({ item, variant = "tile", note, priority = false, showDiscount = true }: {
  item: CardItem; variant?: "row" | "tile"; note?: React.ReactNode; priority?: boolean; showDiscount?: boolean;
}) {
  const facts = listingLine({ ...item, zone: null });
  const isRent = item.offer_type !== "Vând";
  const tags = signals(item, { discount: false });
  // Daily rents have no trusted comparison.
  const meter = showDiscount && item.offer_type !== "De închiriat pe zi" ? (
    <PriceMeter discountPct={item.discount_pct}
      title={item.zone_avg_price_m2 ? `Media anunțurilor asemănătoare: ${eurM2(item.zone_avg_price_m2)}` : undefined} />
  ) : null;
  const href = `/anunt/${item.id}`;
  const place = [item.zone, item.city && item.city !== item.zone && item.city !== "Chișinău" ? item.city : null].filter(Boolean).join(", ");
  const alt = [facts, place].filter(Boolean).join(", ");

  const price = (
    <p className="money leading-tight">
      <span className={`text-[1.3rem] font-bold ${item.active ? "" : "text-ink-3 line-through decoration-1"}`}>{eur(item.price)}</span>
      {isRent && <span className="text-sm font-medium text-ink-2">{priceSuffix(item.offer_type)}</span>}
      {!isRent && item.price_per_m2 ? <span className="ml-2 text-sm font-normal text-ink-3">{eurM2(item.price_per_m2)}</span> : null}
    </p>
  );
  const tagRow = (tags.length > 0 || note) && (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => <Badge key={t.text} tone={t.tone} title={t.title}>{t.text}</Badge>)}
      {note}
    </div>
  );

  if (variant === "tile") {
    return (
      <article className="group relative flex flex-col">
        <div className="relative overflow-hidden rounded-md">
          <PhotoOrPlaceholder file={item.thumb} alt={alt} className="aspect-[4/3] w-full" priority={priority} />
          <div className="absolute right-2 top-2"><SaveButton id={item.id} overlay /></div>
        </div>
        <div className="flex flex-1 flex-col gap-1 pt-2.5">
          {price}
          <Link href={href} className="font-medium leading-snug after:absolute after:inset-0 group-hover:underline group-hover:decoration-rule-strong group-hover:underline-offset-4">
            {facts}
          </Link>
          {place && <p className="flex items-center gap-1 text-sm text-ink-2"><Pin />{place}</p>}
          {meter && <div className="pt-1.5">{meter}</div>}
          {tagRow && <div className="pt-1.5">{tagRow}</div>}
        </div>
      </article>
    );
  }

  return (
    <article className="group relative grid grid-cols-[112px_1fr] gap-3 border-b border-rule py-3 sm:grid-cols-[180px_1fr_auto] sm:gap-4">
      <PhotoOrPlaceholder file={item.thumb} alt={alt} className="aspect-[4/3] w-full rounded-sm" priority={priority} />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="sm:hidden">{price}</div>
        <Link href={href} className="font-medium leading-snug after:absolute after:inset-0 group-hover:underline group-hover:decoration-rule-strong group-hover:underline-offset-4">
          {facts}
        </Link>
        {place && <p className="flex items-center gap-1 text-sm text-ink-2"><Pin />{place}</p>}
        {meter && <div className="mt-1">{meter}</div>}
        {tagRow && <div className="mt-1">{tagRow}</div>}
      </div>
      <div className="col-start-2 flex items-start justify-end sm:col-start-3 sm:flex-col sm:items-end sm:justify-between">
        <div className="hidden text-right sm:block">{price}</div>
        <SaveButton id={item.id} />
      </div>
    </article>
  );
}
