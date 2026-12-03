/**
 * Search state lives in the URL with Romanian keys (?tip=vanzare&camere=2,3).
 * These helpers translate between URL params and the /v2 API params.
 */

export type Params = Record<string, string>;

type Field = { url: string; api: string; values?: Record<string, string> };

const FIELDS: Field[] = [
  { url: "tip", api: "offer", values: { vanzare: "sale", chirie: "rent", zi: "daily" } },
  {
    url: "proprietate", api: "kind",
    values: { apartament: "apartment", camera: "room", case: "houses", casa: "house", duplex: "duplex", townhouse: "townhouse" },
  },
  { url: "camere", api: "rooms" },
  { url: "zona", api: "zones" },
  { url: "oras", api: "city" },
  { url: "pret_min", api: "priceMin" },
  { url: "pret_max", api: "priceMax" },
  { url: "mp_min", api: "m2Min" },
  { url: "mp_max", api: "m2Max" },
  { url: "pret_mp_max", api: "ppmMax" },
  { url: "etaj_min", api: "floorMin" },
  { url: "etaj_max", api: "floorMax" },
  { url: "nu_primul", api: "notFirst", values: { "1": "1" } },
  { url: "nu_ultimul", api: "notLast", values: { "1": "1" } },
  { url: "fond", api: "housing", values: { nou: "new", secundar: "secondary" } },
  { url: "teren_min", api: "landMin" },
  { url: "teren_max", api: "landMax" },
  { url: "nivele", api: "levels" },
  { url: "scazute", api: "dropped", values: { "1": "1" } },
  { url: "sub_medie", api: "belowAvg", values: { "1": "1" } },
  { url: "sub_pret", api: "verdict", values: { "1": "under" } },
  { url: "reducere_min", api: "minDiff" },
  { url: "zona_harta", api: "bbox" },
  { url: "zile", api: "days" },
  { url: "poze", api: "photos", values: { "1": "1" } },
  { url: "harta", api: "withMap", values: { "1": "1" } },
  { url: "inactive", api: "active", values: { "1": "all" } },
  {
    url: "sort", api: "sort",
    values: {
      noi: "newest", pret_asc: "price_asc", pret_desc: "price_desc", pret_mp: "ppm_asc",
      reducere: "discount", scadere: "drop", mp_desc: "m2_desc", teren: "land_desc",
      valoare: "value", economie: "saving",
    },
  },
  { url: "pagina", api: "page" },
  { url: "vedere", api: "view", values: { lista: "list", grila: "grid", harta: "map" } },
];

/** Keys whose free-text value must look like a number or a slug list. */
const NUMERIC = /^\d+(\.\d+)?$/;
const SLUGS = /^[a-z0-9-]+(,[a-z0-9-]+)*$/;
const ROOMS = /^[1-4](,[1-4])*$/;
const BBOX = /^-?\d{1,3}(\.\d+)?(,-?\d{1,3}(\.\d+)?){3}$/;

function validFree(api: string, v: string): boolean {
  if (api === "zones" || api === "city") return SLUGS.test(v);
  if (api === "rooms") return ROOMS.test(v);
  if (api === "bbox") return BBOX.test(v);
  return NUMERIC.test(v);
}

export const DEFAULT_CITY = "chisinau";
export const ALL_CITIES_URL = "toata-moldova";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function toApiParams(url: Record<string, string | string[] | undefined>): Params {
  const out: Params = {};
  for (const f of FIELDS) {
    const raw = first(url[f.url])?.trim();
    if (!raw) continue;
    if (f.url === "oras") {
      if (raw === ALL_CITIES_URL) out.city = "all";
      else if (raw !== DEFAULT_CITY && SLUGS.test(raw)) out.city = raw;
      continue;
    }
    if (f.values) {
      if (Object.hasOwn(f.values, raw)) out[f.api] = f.values[raw]!;
    } else if (validFree(f.api, raw)) out[f.api] = raw;
  }
  // A single room is always "1 room": a rooms filter could only zero the results.
  if (out.kind === "room") delete out.rooms;
  return out;
}

export function toUrlParams(api: Params): Params {
  const out: Params = {};
  for (const f of FIELDS) {
    const v = api[f.api];
    if (!v) continue;
    if (f.api === "city") {
      if (v === "all") out.oras = ALL_CITIES_URL;
      else if (v !== DEFAULT_CITY) out.oras = v;
      continue;
    }
    if (f.values) {
      const key = Object.keys(f.values).find((k) => f.values![k] === v);
      if (key) out[f.url] = key;
    } else out[f.url] = v;
  }
  return out;
}

/** "/cauta?tip=vanzare&…" from API params. */
export function searchHref(api: Params, path = "/cauta"): string {
  const qs = new URLSearchParams(toUrlParams(api)).toString();
  return qs ? `${path}?${qs}` : path;
}
