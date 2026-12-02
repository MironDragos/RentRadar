import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Old addresses keep working (shared links, search engines).
  async redirects() {
    return [
      { source: "/listings", destination: "/cauta", permanent: true },
      { source: "/listings/:id", destination: "/anunt/:id", permanent: true },
      { source: "/deals", destination: "/oferte", permanent: true },
      { source: "/stats", destination: "/statistici", permanent: true },
    ];
  },
};

export default nextConfig;
