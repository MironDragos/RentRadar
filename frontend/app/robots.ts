import type { MetadataRoute } from "next";
import { SITE_URL } from "./lib/seo";

/** The search pages in the sitemap; every other /cauta filter combination stays out of crawls. */
const SEARCHES = ["/cauta?tip=chirie", "/cauta?tip=vanzare&proprietate=apartament", "/cauta?tip=vanzare&proprietate=case", "/cauta?tip=zi"];

/**
 * AI-training crawlers that walk every ad (each one a fresh API call).
 * meta-externalagent alone was 99.9% of all site traffic on 2026-12-09.
 * facebookexternalhit (link previews when someone shares an ad) stays allowed.
 */
const BLOCKED = ["meta-externalagent", "GPTBot", "ClaudeBot", "CCBot", "Bytespider", "Amazonbot", "PetalBot"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: BLOCKED, disallow: "/" },
      {
        userAgent: "*",
        allow: ["/", ...SEARCHES.flatMap((s) => [`${s}$`, `/ru${s}$`])],
        disallow: ["/salvate", "/ru/salvate", "/api/", "/*?*hl=", "/cauta?", "/ru/cauta?"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
