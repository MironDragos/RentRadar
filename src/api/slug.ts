const DIACRITICS: Record<string, string> = {
  ă: "a", â: "a", î: "i", ș: "s", ş: "s", ț: "t", ţ: "t",
};

/** "Poșta Veche" → "posta-veche". Must match the SQL function public.slugify. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[ăâîșşțţ]/g, (c) => DIACRITICS[c]!)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
