/**
 * Crawlers that walk every ad without bringing anyone to the site. Each page they
 * open costs several function calls, out of 1,000,000 free ones a month, plus
 * CPU time out of 4 free hours.
 * - meta-externalagent alone was 99.9% of all site traffic on 2026-12-09.
 * - GoogleOther was 97% of the site's function calls on the evening of 2026-12-29. It is
 *   Google's internal research crawler; Google documents that blocking it does not affect Search.
 * - meta-webindexer feeds Meta AI answers; it was nearly all function calls and CPU late on 2026-12-29.
 * - The last ones sell SEO reports to other sites.
 * next.config.ts turns them away on the CDN; proxy.ts is the fallback for odd spellings.
 * Googlebot (Search) and facebookexternalhit (link previews) must stay allowed.
 */
export const BLOCKED_BOTS = [
  "GoogleOther", "meta-externalagent", "meta-webindexer", "meta-externalads",
  "GPTBot", "ClaudeBot", "CCBot", "Bytespider", "Amazonbot", "PetalBot",
  "AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "DataForSeoBot",
];

const BLOCKED_RE = new RegExp(BLOCKED_BOTS.join("|"), "i");

export const isBlockedBot = (userAgent: string | null) => BLOCKED_RE.test(userAgent ?? "");
