/** ?src= of our tracked links (fb-preturimici-1412). Anything else is ignored. */
export function promoSrc(search: string): string | null {
  const v = new URLSearchParams(search).get("src")?.trim().toLowerCase() ?? "";
  return /^[a-z0-9-]{1,64}$/.test(v) ? v : null;
}
