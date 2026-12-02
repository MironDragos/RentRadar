/** Labels shared by every page that shows a listing. */

export type PropertyKind = "apartment" | "room" | "house" | "duplex" | "townhouse";

export const HOUSE_KINDS: PropertyKind[] = ["house", "duplex", "townhouse"];

export const isHouse = (kind?: string | null) =>
  !!kind && (HOUSE_KINDS as string[]).includes(kind);

const HOUSE_LABEL: Record<string, string> = {
  house: "Casă",
  duplex: "Duplex",
  townhouse: "Townhouse",
};

/** "Casă", "2 camere", "O cameră", … */
export function kindLabel(kind: string | null | undefined, rooms: number | null | undefined): string {
  if (kind && HOUSE_LABEL[kind]) return HOUSE_LABEL[kind];
  if (rooms === null || rooms === undefined) return "Apartament";
  if (rooms === 0) return "Garsonieră";
  if (rooms === 1) return "O cameră";
  return `${rooms} camere`;
}

/** "6 ari · 2 nivele" for houses; empty parts are left out. */
export function houseDetails(land: number | string | null | undefined, levels: number | null | undefined): string {
  const parts: string[] = [];
  if (land !== null && land !== undefined) parts.push(`${Number(land)} ari`);
  if (levels) parts.push(levels === 1 ? "1 nivel" : `${levels} nivele`);
  return parts.join(" · ");
}
