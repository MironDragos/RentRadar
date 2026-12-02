import Link from "next/link";
import type { CardItem } from "../lib/api";
import { eur, eurM2, listingLine, num, pct, relDate } from "../lib/format";
import Badge from "./Badge";
import PhotoOrPlaceholder from "./PhotoOrPlaceholder";
import SaveButton from "./SaveButton";

/** Smaller gaps under the average are noise, not a deal. */
export const MIN_DISCOUNT_BADGE = 5;

const PER: Record<string, string> = { "De închiriat lunar": "/lună", "De închiriat pe zi": "/zi" };

export function priceSuffix(offer: string) {
  return PER[offer] ?? "";
}

/** Small factual signals under a listing: drop, discount, reposts, new, retired. */
export function signals(x: CardItem, opts: { discount?: boolean } = {}) {
  const out: { tone: "drop" | "plain" | "rent"; text: string; title?: string }[] = [];
  if (x.last_drop_amount && x.last_drop_amount > 0) {
    out.push({ tone: "drop", text: `−${eur(x.last_drop_amount)} ${relDate(x.last_drop_date)}`.trim() });
  }
  if (opts.discount !== false && x.discount_pct !== null && x.discount_pct >= MIN_DISCOUNT_BADGE) {
    out.push({
      tone: "drop",
      text: `${pct(x.discount_pct)} sub media zonei`,
      title: x.zone_avg_price_m2 ? `Media comparabilelor: ${eurM2(x.zone_avg_price_m2)}` : undefined,
    });
  }
  if (x.repost_count > 0) out.push({ tone: "plain", text: x.repost_count === 1 ? "Reapărut o dată" : `Reapărut de ${x.repost_count} ori` });
  if (x.first_seen && relDate(x.first_seen) === "azi") out.push({ tone: "plain", text: "Nou azi" });
  if (!x.active) out.push({ tone: "plain", text: "Retras" });
  return out;
}

export default function ListingCard({ item, variant = "row", note, priority = false, showDiscount = true }: {
  item: CardItem; variant?: "row" | "tile"; note?: React.ReactNode; priority?: boolean; showDiscount?: boolean;
}) {
  const line = listingLine(item);
  const isRent = item.offer_type !== "Vând";
  const tags = signals(item, { discount: showDiscount });
  const href = `/anunt/${item.id}`;

  const price = (
    <p className="money">
      <span className={`text-lg font-semibold ${item.active ? "" : "text-ink-2"}`}>{eur(item.price)}</span>
      {isRent && <span className="text-sm text-ink-2">{priceSuffix(item.offer_type)}</span>}
    </p>
  );
  const sub = !isRent && item.price_per_m2 ? <p className="money text-sm text-ink-2">{eurM2(item.price_per_m2)}</p> : null;
  const tagRow = (tags.length > 0 || note) && (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {isRent && <Badge tone="rent">chirie</Badge>}
      {tags.map((t) => <Badge key={t.text} tone={t.tone} title={t.title}>{t.text}</Badge>)}
      {note}
    </div>
  );

  if (variant === "tile") {
    return (
      <article className="group relative">
        <PhotoOrPlaceholder file={item.thumb} alt={line} className="aspect-[4/3] w-full" priority={priority} />
        <div className="mt-2 flex items-start justify-between gap-2">
          <div>
            {price}
            {sub}
          </div>
          <SaveButton id={item.id} />
        </div>
        <Link href={href} className="mt-0.5 block text-sm leading-snug after:absolute after:inset-0 group-hover:underline">
          {line}
        </Link>
        {tagRow}
      </article>
    );
  }

  return (
    <article className="group relative grid grid-cols-[96px_1fr] gap-x-3 gap-y-1 border-b border-rule py-3 sm:grid-cols-[128px_1fr_auto] sm:gap-x-4">
      <PhotoOrPlaceholder file={item.thumb} alt={line} className="row-span-2 aspect-[4/3] w-full sm:row-span-1" priority={priority} />
      <div className="min-w-0">
        <Link href={href} className="block font-medium leading-snug after:absolute after:inset-0 group-hover:underline">
          {line}
        </Link>
        {item.city && item.city !== "Chișinău" && item.city !== item.zone && (
          <p className="text-sm text-ink-2">{item.city}</p>
        )}
        {tagRow}
      </div>
      <div className="flex items-start justify-between gap-2 sm:flex-col sm:items-end sm:text-right">
        <div>
          {price}
          {sub}
        </div>
        <SaveButton id={item.id} />
      </div>
    </article>
  );
}

/** "12% sub media (2 camere, Botanica: 1.180 €/m²)" for deal lists. */
export function dealReference(x: CardItem): string {
  if (x.discount_pct === null || !x.zone_avg_price_m2) return "";
  const group = x.property_kind === "room" ? "camere" :
    ["house", "duplex", "townhouse"].includes(x.property_kind) ? "case" :
    x.rooms && x.rooms >= 4 ? "4+ camere" : x.rooms === 1 ? "1 cameră" : `${num(x.rooms ?? 1)} camere`;
  return `${pct(x.discount_pct)} sub media (${group}${x.zone ? `, ${x.zone}` : ""}: ${eurM2(x.zone_avg_price_m2)})`;
}
