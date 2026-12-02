/**
 * "Poșta Veche" → "posta-veche". Must match the SQL function public.slugify
 * (migration 008): strip accents via NFD, lowercase, non-alphanumerics → "-".
 */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
