/**
 * Crawlers that walk every ad without bringing anyone to the site. Each page they
 * open costs several function calls, out of 1,000,000 free ones a month.
 * - meta-externalagent alone was 99.9% of all site traffic on 2026-12-09.
 * - GoogleOther was 97% of the site's function calls on the evening of 2026-12-29. It is
 *   Google's internal research crawler; Google documents that blocking it does not affect Search.
 * Googlebot (Search) and facebookexternalhit (link previews) must stay allowed.
 */
export const BLOCKED_BOTS = ["GoogleOther", "meta-externalagent", "GPTBot", "ClaudeBot", "CCBot", "Bytespider", "Amazonbot", "PetalBot"];

const BLOCKED_RE = new RegExp(BLOCKED_BOTS.join("|"), "i");

export const isBlockedBot = (userAgent: string | null) => BLOCKED_RE.test(userAgent ?? "");
