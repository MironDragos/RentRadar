// Small helpers for bot text. Messages use Telegram's HTML mode, so every value
// that comes from a listing goes through esc().

export const SITE_URL = (process.env.SITE_URL ?? "https://rent-radar-front.vercel.app").replace(/\/$/, "");
const PHOTO_BASE = "https://i.simpalsmedia.com/999.md/BoardImages/900x900";

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 65000 -> "65 000" */
export const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export const listingUrl = (id: number) => `${SITE_URL}/anunt/${id}`;

/** Cover photo URL, or null when the listing has none we can use. */
export function coverPhoto(l: { images: string[] | null }): string | null {
  const file = l.images?.[0];
  return file && /^[\w-]+\.(jpe?g|png|webp)$/i.test(file) ? `${PHOTO_BASE}/${file}` : null;
}
