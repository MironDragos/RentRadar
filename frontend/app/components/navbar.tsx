"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSaved } from "../lib/saved";

const LINKS = [
  { href: "/cauta", label: "Caută" },
  { href: "/oferte", label: "Oferte" },
  { href: "/scaderi", label: "Scăderi de preț" },
  { href: "/zone", label: "Zone" },
  { href: "/statistici", label: "Statistici" },
];

export default function Navbar() {
  const path = usePathname();
  const saved = useSaved();
  const current = (href: string) => path === href || path.startsWith(`${href}/`);

  const linkClass = (on: boolean) =>
    `whitespace-nowrap py-3 transition-colors ${
      on ? "text-ink underline decoration-2 underline-offset-[14px]" : "text-ink-2 hover:text-ink"
    }`;

  return (
    <header className="border-b border-rule bg-paper">
      <div className="mx-auto flex max-w-7xl flex-wrap items-baseline justify-between gap-x-8 px-4 pt-4 sm:px-6 md:flex-nowrap md:pt-0">
        <Link href="/" className="font-serif text-[1.6rem] font-semibold tracking-tight text-ink md:py-3">
          RentRadar
        </Link>
        <Link
          href="/salvate"
          className={`text-sm md:order-last ${linkClass(current("/salvate"))}`}
          aria-current={current("/salvate") ? "page" : undefined}
        >
          Salvate{saved.length > 0 && <span className="ml-1 text-ink-3">({saved.length})</span>}
        </Link>
        <nav
          aria-label="Secțiuni"
          className="-mx-4 flex w-[calc(100%+2rem)] gap-6 overflow-x-auto px-4 text-sm [scrollbar-width:none] md:mx-0 md:w-auto md:flex-1 md:overflow-visible md:px-0"
        >
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={linkClass(current(l.href))}
              aria-current={current(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
