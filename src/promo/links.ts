// Tracked links to our listing pages: ?src=fb-<where>-<ddmm>[-<variant>] (counted by POST /v2/promo/click).
export const PROMO_SITE = "https://rent-radar-front.vercel.app";

/** "2026-12-14" → "1412". */
export const ddmm = (day: string) => `${day.slice(8, 10)}${day.slice(5, 7)}`;

/**
 * A variant slug (an A/B label: "lista", "unul", "reply"): a letter, then up to 19
 * letters/digits. No dashes, so the src still splits unambiguously.
 */
export const VARIANT = /^[a-z][a-z0-9]{0,19}$/;

/** The variant, lowercased, or an error naming the rule. */
export function checkVariant(v: string): string {
  const s = v.trim().toLowerCase();
  if (!VARIANT.test(s)) throw new Error(`variant "${v}": use a letter, then up to 19 letters or digits (e.g. lista, unul, reply)`);
  return s;
}

/** where: "page", a group slug, or "reply"; variant: optional A/B label. */
export const trackedSrc = (where: string, day: string, variant?: string | null) =>
  `fb-${where}-${ddmm(day)}${variant ? `-${variant}` : ""}`;

export const trackedUrl = (id: number, where: string, day: string, variant?: string | null) =>
  `${PROMO_SITE}/anunt/${id}?src=${trackedSrc(where, day, variant)}`;

/**
 * Takes `--variant <slug>` (or `--variant=<slug>`) out of CLI arguments.
 * Returns the other arguments in order and the checked variant (null when absent).
 */
export function takeVariant(argv: string[]): { rest: string[]; variant: string | null } {
  const rest: string[] = [];
  let variant: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--variant") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error("--variant needs a value, e.g. --variant lista");
      variant = checkVariant(v);
    } else if (a.startsWith("--variant=")) {
      variant = checkVariant(a.slice("--variant=".length));
    } else rest.push(a);
  }
  return { rest, variant };
}
