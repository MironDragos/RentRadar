/** Pure URL-state rules for /cauta, shared by every filter control. */
import { APT_ONLY, HOUSE_ONLY, HOUSE_URL_KINDS } from "./labels";

export type Patch = Record<string, string | null>;
const PRICE_KEYS = ["pret_min", "pret_max", "pret_mp_max"];

/**
 * Applies a patch to a query string and returns the new query string.
 * Drops filters that stop applying (other property type, other offer type)
 * and resets the page unless the patch sets it.
 */
export function applyPatch(qs: string, patch: Patch): string {
  const prev = new URLSearchParams(qs);
  const next = new URLSearchParams(qs);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === "") next.delete(k);
    else next.set(k, v);
  }
  if ("proprietate" in patch) {
    const kind = next.get("proprietate") ?? "";
    const houses = HOUSE_URL_KINDS.includes(kind);
    if (houses) APT_ONLY.forEach((k) => next.delete(k));
    if (kind === "apartament" || kind === "camera") HOUSE_ONLY.forEach((k) => next.delete(k));
    // A single room is always "1 room": a rooms filter could only zero the results.
    if (kind === "camera") next.delete("camere");
    if (!houses && next.get("sort") === "teren") next.delete("sort");
  }
  // Sale prices make no sense as rents (and the reverse): start over.
  if ("tip" in patch && (prev.get("tip") ?? "") !== (next.get("tip") ?? "")) {
    PRICE_KEYS.forEach((k) => next.delete(k));
  }
  if (!("pagina" in patch)) next.delete("pagina");
  return next.toString();
}
