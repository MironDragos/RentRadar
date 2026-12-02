"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useSaved } from "../lib/saved";

type Item = { href: string; label: string; on: (path: string, q: URLSearchParams) => boolean };

const LINKS: Item[] = [
  { href: "/cauta?tip=chirie", label: "Chirii", on: (p, q) => p === "/cauta" && q.get("tip") === "chirie" && !q.get("proprietate")?.match(/^(case|casa|duplex|townhouse)$/) },
  { href: "/cauta?tip=vanzare", label: "Vânzări", on: (p, q) => p === "/cauta" && q.get("tip") === "vanzare" && !q.get("proprietate")?.match(/^(case|casa|duplex|townhouse)$/) },
  { href: "/cauta?proprietate=case", label: "Case", on: (p, q) => p === "/cauta" && !!q.get("proprietate")?.match(/^(case|casa|duplex|townhouse)$/) },
  { href: "/cauta?tip=zi", label: "Pe zi", on: (p, q) => p === "/cauta" && q.get("tip") === "zi" },
  { href: "/scaderi", label: "Prețuri scăzute", on: (p) => p.startsWith("/scaderi") },
  { href: "/oferte", label: "Sub prețul pieței", on: (p) => p.startsWith("/oferte") },
  { href: "/zone", label: "Prețuri pe zone", on: (p) => p.startsWith("/zone") || p.startsWith("/statistici") },
];

export default function Navbar() {
  const path = usePathname();
  const q = new URLSearchParams(useSearchParams().toString());
  const saved = useSaved();
  const savedOn = path.startsWith("/salvate");

  return (
    <header className="border-b border-rule bg-sheet">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 px-4 sm:px-6 lg:flex-nowrap">
        <Link href="/" className="flex items-center gap-2 py-3 text-xl font-bold tracking-tight text-ink" aria-label="RentRadar, pagina principală">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <rect width="26" height="26" rx="6" fill="var(--brand)" />
            <path d="M6 13.5 13 7l7 6.5V20h-4.5v-4.5h-5V20H6z" fill="#fff" />
          </svg>
          RentRadar
        </Link>
        <Link
          href="/salvate"
          aria-current={savedOn ? "page" : undefined}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold lg:order-last ${
            savedOn ? "bg-ink text-sheet" : "text-ink hover:bg-paper"
          }`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.6 5c2.1 0 3.6 1.2 5.4 3.2C13.8 6.2 15.3 5 17.4 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z"
              fill={saved.length ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" />
          </svg>
          Salvate{saved.length > 0 && <span className="money">({saved.length})</span>}
        </Link>
        <nav
          aria-label="Secțiuni"
          className="-mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] lg:mx-0 lg:w-auto lg:flex-1 lg:overflow-visible lg:px-0 lg:pb-0"
        >
          {LINKS.map((l) => {
            const on = l.on(path, q);
            return (
              <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined}
                className={`whitespace-nowrap rounded-full px-3 py-2 text-[0.9375rem] font-medium transition-colors ${
                  on ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-paper hover:text-ink"
                }`}>
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
