import type { CardItem } from "./api";
import { eurM2, num, pct } from "./format";

/** Under this, "below the zone average" is noise, not a deal. */
export const MIN_DEAL_PCT = 1;

type DealFields = Pick<CardItem, "property_kind" | "rooms" | "zone" | "zone_avg_price_m2" | "discount_pct">;

const HOUSE_KINDS = ["house", "duplex", "townhouse"];

/** "12% sub media (2 camere, Botanica: 1.180 €/m²)" for deal lists; "" when there is no real deal. */
export function dealReference(x: DealFields): string {
  if (x.discount_pct === null || x.discount_pct < MIN_DEAL_PCT || !x.zone_avg_price_m2) return "";
  const group = x.property_kind === "room" ? "camere de închiriat" :
    HOUSE_KINDS.includes(x.property_kind) ? "case" :
    x.rooms && x.rooms >= 4 ? "4+ camere" : x.rooms === 1 ? "1 cameră" : `${num(x.rooms ?? 1)} camere`;
  return `${pct(x.discount_pct)} sub media (${group}${x.zone ? `, ${x.zone}` : ""}: ${eurM2(x.zone_avg_price_m2)})`;
}
