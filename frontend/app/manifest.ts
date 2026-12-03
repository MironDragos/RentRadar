import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RentRadar · chirii și locuințe în Chișinău",
    short_name: "RentRadar",
    description: "Chirii și locuințe de vânzare în Chișinău, la prețul corect.",
    start_url: "/",
    display: "standalone",
    background_color: "#f3f5f2",
    theme_color: "#285a40",
    lang: "ro",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
