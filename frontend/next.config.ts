import type { NextConfig } from "next";
import { BLOCKED_BOTS } from "./app/lib/bots";

const nextConfig: NextConfig = {
  // Old addresses keep working (shared links, search engines).
  async redirects() {
    return [
      // Redirects run on the CDN before proxy.ts, so these crawlers cost no function call or CPU.
      {
        source: "/:path((?!robots\\.txt$).*)",
        has: [{ type: "header", key: "user-agent", value: `.*(?:${BLOCKED_BOTS.join("|")}).*` }],
        destination: "/robots.txt",
        permanent: false,
      },
      { source: "/listings", destination: "/cauta", permanent: true },
      { source: "/listings/:id", destination: "/anunt/:id", permanent: true },
      { source: "/deals", destination: "/oferte", permanent: true },
      { source: "/stats", destination: "/statistici", permanent: true },
    ];
  },
};

export default nextConfig;
