"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSaved } from "../lib/saved";
import { usePagePath, useT } from "../lib/i18n/client";

const HOUSES = /^(case|casa|duplex|townhouse)$/;

export default function Navbar() {
  const { lang, t, href } = useT();
  const path = usePagePath();
  const sp = useSearchParams();
  const saved = useSaved();
  const qs = sp.toString();
  const tip = sp.get("tip");

  const links: { to: string; label: string; on: boolean }[] = [
    { to: "/cauta?tip=chirie", label: t.nav.rent, on: path === "/cauta" && (tip === "chirie" || tip === "zi") },
    { to: "/cauta?tip=vanzare", label: t.nav.sale, on: path === "/cauta" && (tip === "vanzare" || HOUSES.test(sp.get("proprietate") ?? "")) },
    { to: "/oferte", label: t.nav.offers, on: path.startsWith("/oferte") },
    { to: "/statistici", label: t.nav.stats, on: path.startsWith("/statistici") || path.startsWith("/zone") },
  ];
  const here = `${path}${qs ? `?${qs}` : ""}`;
  const roHref = `${path}?${new URLSearchParams([...sp.entries(), ["hl", "ro"]]).toString()}`;
  const ruHref = `/ru${path === "/" ? "" : path}${qs ? `?${qs}` : ""}`;

  return (
    <header className="bg-tei text-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-6 px-4 sm:px-6 md:h-[58px] md:flex-nowrap">
        <Link href={href("/")} aria-label={t.nav.home}
          className="flex items-center py-3 font-serif text-[21px] font-bold no-underline after:ml-1 after:inline-block after:size-[7px] after:rounded-full after:bg-blossom after:content-['']">
          RentRadar
        </Link>
        <div className="ml-auto flex items-center gap-2 md:order-last">
          <Link href={href("/salvate")} aria-current={path.startsWith("/salvate") ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[15px] no-underline ${path.startsWith("/salvate") ? "bg-white/15" : "opacity-85 hover:opacity-100"}`}>
            <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.6 5c2.1 0 3.6 1.2 5.4 3.2C13.8 6.2 15.3 5 17.4 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z"
                fill={saved.length ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" />
            </svg>
            {t.nav.saved}{saved.length > 0 && <span className="money">({saved.length})</span>}
          </Link>
          <div role="group" aria-label={t.nav.lang} className="flex overflow-hidden rounded-full border-[1.5px] border-white text-sm font-bold">
            <a href={lang === "ro" ? here : roHref} lang="ro" aria-current={lang === "ro" ? "true" : undefined}
              className={`px-2.5 py-1 no-underline ${lang === "ro" ? "bg-white text-tei" : "bg-black/25 hover:bg-black/40"}`}>RO</a>
            <a href={lang === "ru" ? `/ru${here === "/" ? "" : here}` : ruHref} lang="ru" aria-current={lang === "ru" ? "true" : undefined}
              className={`px-2.5 py-1 no-underline ${lang === "ru" ? "bg-white text-tei" : "bg-black/25 hover:bg-black/40"}`}>RU</a>
          </div>
        </div>
        <nav aria-label={t.nav.sections}
          className="-mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] md:mx-0 md:w-auto md:overflow-visible md:px-0 md:pb-0">
          {links.map((l) => (
            <Link key={l.to} href={href(l.to)} aria-current={l.on ? "page" : undefined}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[16px] no-underline ${l.on ? "bg-white/15" : "opacity-85 hover:opacity-100"}`}>
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
