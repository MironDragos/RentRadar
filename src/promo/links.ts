// Tracked links to our listing pages: ?src=fb-<where>-<ddmm> (counted by POST /v2/promo/click).
export const PROMO_SITE = "https://rent-radar-front.vercel.app";

/** "2026-12-14" → "1412". */
export const ddmm = (day: string) => `${day.slice(8, 10)}${day.slice(5, 7)}`;

/** where: "page", a group slug, or "reply". */
export const trackedUrl = (id: number, where: string, day: string) =>
  `${PROMO_SITE}/anunt/${id}?src=fb-${where}-${ddmm(day)}`;
