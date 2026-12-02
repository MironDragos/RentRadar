const DIACRITICS_MAP: Record<string, string> = {
  ă: "a", â: "a", î: "i", ș: "s", ş: "s", ț: "t", ţ: "t",
  Ă: "a", Â: "a", Î: "i", Ș: "s", Ş: "s", Ț: "t", Ţ: "t",
};
const HOUSE_NUMBER_PLACEHOLDERS = new Set(["", ".", "*", "-", "_"]);
// Romanian and Russian street-type prefixes ("str.", "bd.", "ул.", "пер.", …).
// The dot may be followed directly by the name ("bd.MOSCOVA").
const STREET_PREFIXES =
  /^(str\.|str|bd\.|bd-ul|bd|bulevardul|sos\.|sos|soseaua|aleea|piata|p-ta\.|ул\.|ул|пер\.|бул\.|пр\.|ш\.)(\s+|(?<=\.))/i;

function stripDiacritics(str: string): string {
  return str
    .split("")
    .map((ch) => DIACRITICS_MAP[ch] ?? ch)
    .join("")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export function normalizeStreet(raw: string): string {
  let s = stripDiacritics(raw.trim().toLowerCase());
  s = s.replace(STREET_PREFIXES, "");
  return s.replace(/\s+/g, " ").trim();
}

export function normalizeHouseNumber(raw: string): string {
  const s = raw.trim().toUpperCase().replace(/\s+/g, ""); // "19 A" -> "19A"
  return HOUSE_NUMBER_PLACEHOLDERS.has(s) ? "" : s;
}

/** 999.md spells some districts more than one way; keep one spelling. */
const ZONE_SPELLINGS: Record<string, string> = { "Rîșcani": "Râșcani" };

/** Comma-below ș/ț instead of the old cedilla ş/ţ that 999.md sometimes uses. */
export function normalizePlace(name: string): string {
  return name.replace(/[şţŞŢ]/g, (c) => ({ ş: "ș", ţ: "ț", Ş: "Ș", Ţ: "Ț" })[c]!);
}

export function normalizeZone(zone: string): string {
  const z = normalizePlace(zone);
  return ZONE_SPELLINGS[z] ?? z;
}
