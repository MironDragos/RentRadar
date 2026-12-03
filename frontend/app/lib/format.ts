/** Number formatting, the same in both languages: 55 330 €, 1 180 €/m², 12%. */

const group = (n: number) => {
  const s = String(Math.round(Math.abs(n)));
  return (n < 0 ? "−" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
};

const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export const num = (n: number | null | undefined) => (ok(n) ? group(n) : "");
export const eur = (n: number | null | undefined) => (ok(n) ? `${group(n)}\u00a0€` : "");
/** Rent-sized values (under 100 €/m²) keep one decimal: "5,3 €/m²". */
export const eurM2 = (n: number | null | undefined) =>
  !ok(n) ? "" : Math.abs(n) < 100 ? `${(Math.round(n * 10) / 10).toString().replace(".", ",")}\u00a0€/m²` : `${group(n)}\u00a0€/m²`;
export const pct = (n: number | null | undefined) => (ok(n) ? `${Math.round(n)}%` : "");

const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];

const parseDay = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y!, m! - 1, d!);
};

/** "12 sep" (or "12 sep 2025" for another year). */
export function shortDate(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const d = parseDay(iso);
  if (Number.isNaN(d.getTime())) return "";
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "azi", "ieri", "acum 4 zile", then a short date after a week. */
export function relDate(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const d = parseDay(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today.getTime() - d.getTime()) / 86_400_000);
  if (days <= 0) return "azi";
  if (days === 1) return "ieri";
  if (days < 7) return `acum ${days} zile`;
  return shortDate(iso, now);
}

export type LineFields = {
  property_kind: string;
  rooms?: number | null;
  m2?: number | null;
  floor?: number | null;
  total_floors?: number | null;
  land_area?: number | null;
  levels?: number | null;
  zone?: string | null;
};

const HOUSE_LABEL: Record<string, string> = { house: "Casă", duplex: "Duplex", townhouse: "Townhouse" };

export const isHouseKind = (kind: string) => Object.hasOwn(HOUSE_LABEL, kind);

export function kindLabel(kind: string): string {
  if (Object.hasOwn(HOUSE_LABEL, kind)) return HOUSE_LABEL[kind]!;
  return kind === "room" ? "Cameră" : "Apartament";
}

const plural = (n: number, one: string, many: string) => `${group(n)} ${n === 1 ? one : many}`;

/** "2 camere, 54 m², etaj 3/9, Botanica"; missing parts are left out. */
export function listingLine(x: LineFields): string {
  const parts: string[] = [];
  if (isHouseKind(x.property_kind)) {
    parts.push(kindLabel(x.property_kind));
    if (ok(x.m2)) parts.push(`${group(x.m2)} m²`);
    if (ok(x.land_area)) parts.push(`${String(Number(x.land_area)).replace(".", ",")} ari`);
    if (ok(x.levels)) parts.push(plural(x.levels, "nivel", "nivele"));
  } else {
    if (x.property_kind === "room") parts.push("Cameră");
    else if (ok(x.rooms) && x.rooms > 0) parts.push(plural(x.rooms, "cameră", "camere"));
    else parts.push("Apartament");
    if (ok(x.m2)) parts.push(`${group(x.m2)} m²`);
    if (ok(x.floor)) parts.push(ok(x.total_floors) ? `etaj ${x.floor}/${x.total_floors}` : `etaj ${x.floor}`);
  }
  if (x.zone) parts.push(x.zone);
  return parts.join(", ");
}
