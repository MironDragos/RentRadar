import type { NextConfig } from "next";
import { ALLOWED_UA, ROBOT_UA } from "./app/lib/bots";
import { OLD_HOST } from "./app/lib/oldHost";
import { SITE_URL } from "./app/lib/seo";

const NOT_FOR_ROBOTS = "/:path((?!robots\\.txt$|\\.well-known/).*)";

const nextConfig: NextConfig = {
  // Old addresses keep working (shared links, search engines).
  async redirects() {
    return [
      // Redirects run on the CDN before proxy.ts, so unwanted robots cost no function call or CPU.
      // /.well-known/ stays open for certificate checks.
      {
        source: NOT_FOR_ROBOTS,
        has: [{ type: "header", key: "user-agent", value: ROBOT_UA }],
        missing: [{ type: "header", key: "user-agent", value: ALLOWED_UA }],
        destination: "/robots.txt",
        permanent: false,
      },
      {
        source: NOT_FOR_ROBOTS,
        missing: [{ type: "header", key: "user-agent" }],
        destination: "/robots.txt",
        permanent: false,
      },
      // The usual move to the new address, also without a function call; the query (?src=) is kept.
      // proxy.ts handles the rest: Russian readers, ?hl= and the saved-ads handover (?muta=1).
      {
        source: "/:path((?!_next/|_vercel/|api/|favicon|.*\\..*).*)",
        has: [{ type: "host", value: OLD_HOST.replaceAll(".", "\\.") }],
        missing: [
          { type: "cookie", key: "lang", value: "ru" },
          { type: "query", key: "hl" },
          { type: "query", key: "muta" },
        ],
        destination: `${SITE_URL}/:path`,
        permanent: true,
      },
      { source: "/listings", destination: "/cauta", permanent: true },
      { source: "/listings/:id", destination: "/anunt/:id", permanent: true },
      { source: "/deals", destination: "/oferte", permanent: true },
      { source: "/stats", destination: "/statistici", permanent: true },
    ];
  },
};

export default nextConfig;
