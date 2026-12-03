/** Search-engine and link-preview tags shared by every page. */
import type { Metadata } from "next";
import { localize, type Lang } from "./i18n";

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://rent-radar-front.vercel.app").replace(/\/$/, "");
export const SITE_NAME = "RentRadar";
const LOCALE: Record<Lang, string> = { ro: "ro_MD", ru: "ru_MD" };

type PageMeta = {
  /** Page title; the layout adds " · RentRadar" unless `absolute`. */
  title: string;
  absolute?: boolean;
  description: string;
  /** Romanian path with only the query that changes the content, e.g. "/cauta?tip=chirie". */
  path: string;
  /** Share picture; the RentRadar card when absent. */
  image?: string;
  noindex?: boolean;
  /** False for pages that only exist in Romanian. */
  russian?: boolean;
};

export function pageMeta(lang: Lang, p: PageMeta): Metadata {
  const russian = p.russian !== false;
  const ro = p.path;
  const ru = localize("ru", p.path);
  const url = lang === "ru" && russian ? ru : ro;
  const image = p.image ?? (lang === "ru" ? "/og-ru.png" : "/og.png");
  const full = p.absolute ? p.title : `${p.title} · ${SITE_NAME}`;
  return {
    title: p.absolute ? { absolute: p.title } : p.title,
    description: p.description,
    alternates: { canonical: url, languages: russian ? { ro, ru, "x-default": ro } : { ro, "x-default": ro } },
    openGraph: {
      type: "website", siteName: SITE_NAME, locale: LOCALE[lang], url, title: full, description: p.description,
      images: [p.image ? { url: image } : { url: image, width: 1200, height: 630, alt: SITE_NAME }],
    },
    twitter: { card: "summary_large_image", title: full, description: p.description, images: [image] },
    ...(p.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/** Structured data for search engines, as a <script type="application/ld+json"> body. */
export function jsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
