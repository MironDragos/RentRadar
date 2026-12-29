import type { MetadataRoute } from "next";
import { ALLOWED_BOTS } from "./lib/bots";
import { SITE_URL } from "./lib/seo";

/** The search pages in the sitemap; every other /cauta filter combination stays out of crawls. */
const SEARCHES = ["/cauta?tip=chirie", "/cauta?tip=vanzare&proprietate=apartament", "/cauta?tip=vanzare&proprietate=case", "/cauta?tip=zi"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", disallow: "/" },
      {
        userAgent: ALLOWED_BOTS,
        allow: ["/", ...SEARCHES.flatMap((s) => [`${s}$`, `/ru${s}$`])],
        disallow: ["/salvate", "/ru/salvate", "/api/", "/*?*hl=", "/cauta?", "/ru/cauta?"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
