export type SP = Record<string, string | string[] | undefined>;

/** First value of a search param, or "". */
export const one = (sp: SP, k: string): string => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};

/** Plain string record of the search params (for links that keep them). */
export const flat = (sp: SP): Record<string, string> =>
  Object.fromEntries(Object.keys(sp).map((k) => [k, one(sp, k)]).filter(([, v]) => v));

/** Zone slug list from ?zona= that is safe to pass on. */
export const zonesParam = (sp: SP) => (/^[a-z0-9-]+(,[a-z0-9-]+)*$/.test(one(sp, "zona")) ? one(sp, "zona") : undefined);

export const pageParam = (sp: SP) => (/^\d{1,4}$/.test(one(sp, "pagina")) ? one(sp, "pagina") : undefined);

/** City slug from ?oras=, or undefined when missing or unsafe (then the API uses Chișinău). */
export const cityParam = (sp: SP) => (/^[a-z0-9-]{1,80}$/.test(one(sp, "oras")) ? one(sp, "oras") : undefined);
