import type { MetadataRoute } from "next";
import { apiGet, type ZonesResponse } from "./lib/api";
import { localize } from "./lib/i18n";
import { SITE_URL } from "./lib/seo";

// Listings change once a night; rebuild the map at most every hour.
export const revalidate = 3600;

const STATIC: [string, MetadataRoute.Sitemap[number]["changeFrequency"], number][] = [
  ["/", "daily", 1],
  ["/cauta?tip=chirie", "daily", 0.9],
  ["/cauta?tip=vanzare&proprietate=apartament", "daily", 0.9],
  ["/cauta?tip=vanzare&proprietate=case", "daily", 0.8],
  ["/cauta?tip=zi", "daily", 0.7],
  ["/oferte", "daily", 0.8],
  ["/statistici", "weekly", 0.6],
  ["/statistici?tab=vanzare", "weekly", 0.6],
  ["/statistici?tab=case", "weekly", 0.5],
  ["/statistici?tab=zi", "weekly", 0.5],
  ["/confidentialitate", "yearly", 0.2],
];

// Next writes these straight into the XML, so a bare "&" breaks the whole file.
const abs = (path: string) => `${SITE_URL}${path}`.replaceAll("&", "&amp;");
const both = (path: string) => ({ languages: { ro: abs(path), ru: abs(localize("ru", path)) } });

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const out: MetadataRoute.Sitemap = STATIC.map(([path, changeFrequency, priority]) => ({
    url: abs(path), lastModified: now, changeFrequency, priority, alternates: both(path),
  }));

  const [zones, listings] = await Promise.all([
    apiGet<ZonesResponse>("/zones").catch(() => null),
    apiGet<{ items: [number, string][] }>("/sitemap").catch(() => null),
  ]);
  if (zones) {
    out.push({ url: `${SITE_URL}/zone`, lastModified: now, changeFrequency: "weekly", priority: 0.5 });
    for (const z of zones.zones) out.push({ url: `${SITE_URL}/zone/${z.slug}`, lastModified: now, changeFrequency: "weekly", priority: 0.5 });
  }
  for (const [id, day] of listings?.items ?? []) {
    out.push({ url: `${SITE_URL}/anunt/${id}`, lastModified: day, changeFrequency: "weekly", priority: 0.4, alternates: both(`/anunt/${id}`) });
  }
  return out;
}
