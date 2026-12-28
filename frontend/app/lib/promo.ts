/** ?src= of our tracked links (fb-preturimici-1412). Anything else is ignored. */
export function promoSrc(search: string): string | null {
  const v = new URLSearchParams(search).get("src")?.trim().toLowerCase() ?? "";
  return /^[a-z0-9-]{1,64}$/.test(v) ? v : null;
}

/**
 * src under which a press on the Facebook Page button is saved in promo_click
 * ("buton-fb-dm-2812"); null for visitors who didn't come from one of our Facebook links.
 * The weekly summary counts these apart from visits (src/promo/stats.ts).
 */
export function fbButtonSrc(search: string): string | null {
  const v = promoSrc(search);
  return v?.startsWith("fb-") ? `buton-${v}`.slice(0, 64) : null;
}
