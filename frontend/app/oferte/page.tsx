import type { Metadata } from "next";
import Link from "../components/Link";
import { Suspense } from "react";
import EmptyState from "../components/EmptyState";
import ListingCard from "../components/ListingCard";
import Pagination from "../components/Pagination";
import PhotoOrPlaceholder from "../components/PhotoOrPlaceholder";
import { GapBadge } from "../components/Verdict";
import { apiGet, getFacets, type CardPage } from "../lib/api";
import { eur, num } from "../lib/format";
import { fmt, localize, plural } from "../lib/i18n";
import { getT } from "../lib/i18n/server";
import { daysSince, facts, per, shortDate, zoneName } from "../lib/text";
import { verdictOf } from "../lib/verdict";
import OffersFilters from "./OffersFilters";
import { pageMeta } from "../lib/seo";

type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const { lang, t } = await getT();
  const sp = await searchParams;
  return pageMeta(lang, { title: t.offers.title, description: t.offers.lead, path: "/oferte", noindex: Object.keys(sp).length > 0 });
}

const TABS = {
  chirie: { offer: "rent", kind: undefined },
  vanzare: { offer: "sale", kind: "apartments" },
  case: { offer: "sale", kind: "houses" },
  zi: { offer: "daily", kind: undefined },
} as const;
type Tab = keyof typeof TABS;
const SORT_API: Record<string, string> = { valoare: "value", economie: "saving", noi: "newest", scadere: "drop", pret_asc: "price_asc" };
const PAGE = 30;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const digits = (v: string) => (/^\d{1,9}$/.test(v) ? v : undefined);

export default async function OffersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { lang, t } = await getT();
  const tab: Tab = (Object.keys(TABS) as Tab[]).includes(one(sp.tab) as Tab) ? (one(sp.tab) as Tab) : "chirie";
  const drops = one(sp.mod) === "ieftinite";
  const cards = one(sp.vedere) === "carduri";
  const sortKey = SORT_API[one(sp.sort)] ? one(sp.sort) : drops ? "scadere" : "noi";
  const page = Math.max(1, Number(digits(one(sp.pagina)) ?? 1));
  const zona = /^[a-z0-9-]+$/.test(one(sp.zona)) ? one(sp.zona) : undefined;
  const rooms = /^[1-4]$/.test(one(sp.camere)) ? one(sp.camere) : undefined;
  const minDiff = ["10", "20", "30"].includes(one(sp.reducere_min)) ? one(sp.reducere_min) : undefined;
  const base = { offer: TABS[tab].offer, kind: TABS[tab].kind, zones: zona, rooms, priceMax: digits(one(sp.pret_max)) };

  const [res, facets] = await Promise.all([
    drops
      ? apiGet<CardPage>("/price-drops", { ...base, sort: SORT_API[sortKey], page: String(page), limit: String(PAGE) })
      : apiGet<CardPage>("/listings", { ...base, verdict: "under", minDiff, sort: SORT_API[sortKey], page: String(page), limit: String(PAGE) }),
    getFacets({ offer: base.offer, kind: base.kind }),
  ]);
  const zones = facets.zones.filter((z) => z.group !== "other").slice(0, 40).map((z) => ({ slug: z.slug, name: zoneName(lang, z.name) }));

  const keep: Record<string, string> = Object.fromEntries(
    Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && v ? [[k, v]] : [])),
  );
  const link = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) if (v) q.set(k, v); else q.delete(k);
    q.delete("pagina");
    const s = q.toString();
    return localize(lang, s ? `/oferte?${s}` : "/oferte");
  };
  const tabLabel: Record<Tab, string> = { chirie: t.services.rentTab, vanzare: t.services.saleTab, case: t.services.housesTab, zi: t.services.dailyTab };
  const th = (label: string, sort?: string) => (
    <th scope="col" className="px-3 py-2.5 text-left font-normal text-ink-2" aria-sort={sort && sort === sortKey ? "descending" : undefined}>
      {sort ? <Link href={link({ sort })} className={`no-underline hover:text-ink ${sort === sortKey ? "font-bold text-ink" : ""}`}>{label}{sort === sortKey ? " ↓" : ""}</Link> : label}
    </th>
  );

  return (
    <main className="mx-auto max-w-[1240px] px-4 pt-6 sm:px-6">
      <h1 className="text-[34px] sm:text-[40px]">{t.offers.title}</h1>
      <p className="mt-1 max-w-[60ch] text-[17px] text-ink-2 sm:text-[18px]">{t.offers.lead}<span className="hidden sm:inline"> {t.offers.how}</span></p>

      <nav aria-label={t.offers.title} className="-mx-4 mt-5 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {(Object.keys(TABS) as Tab[]).map((k) => (
          <Link key={k} href={link({ tab: k === "chirie" ? null : k, zona: null, camere: null })} aria-current={k === tab ? "page" : undefined} className="chip no-underline">{tabLabel[k]}</Link>
        ))}
      </nav>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div role="group" className="inline-flex rounded-full border border-rule bg-sheet p-1">
          {[[null, t.offers.modeUnder], ["ieftinite", t.offers.modeDrops]].map(([m, label]) => (
            <Link key={label} href={link({ mod: m, sort: null, reducere_min: null })} aria-current={(m === "ieftinite") === drops ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-[15px] no-underline ${(m === "ieftinite") === drops ? "bg-tei-soft font-bold text-tei" : "text-ink-2 hover:text-ink"}`}>{label}</Link>
          ))}
        </div>
      </div>

      <div className="panel mt-4 p-4">
        <Suspense><OffersFilters zones={zones} drops={drops} /></Suspense>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2">
          <b className="price money text-[19px] text-ink">{num(res.total)}</b> {plural(lang, res.total, t.offers.offersWord)}
        </p>
        <div role="group" className="hidden rounded-full border border-rule bg-sheet p-1 md:inline-flex">
          {[[null, t.offers.table], ["carduri", t.offers.cards]].map(([vv, label]) => (
            <Link key={label} href={link({ vedere: vv })} aria-current={(vv === "carduri") === cards ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-[15px] no-underline ${(vv === "carduri") === cards ? "bg-tei-soft font-bold text-tei" : "text-ink-2 hover:text-ink"}`}>{label}</Link>
          ))}
        </div>
      </div>

      {res.items.length === 0 ? (
        <div className="mt-4"><EmptyState title={t.offers.empty} action={{ href: localize(lang, "/oferte"), label: t.search.clearAll }}>{t.offers.emptyBody}</EmptyState></div>
      ) : (
        <>
          <div className="mt-4 space-y-3 sm:hidden">
            {res.items.map((x, i) => <ListingCard key={x.id} item={x} variant="row" priority={i < 4} />)}
          </div>
          <div className={`mt-4 hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-4 ${cards ? "" : "md:hidden"}`}>
            {res.items.map((x, i) => <ListingCard key={x.id} item={x} priority={i < 4} />)}
          </div>
          {!cards && (
            <div className="panel mt-4 hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-[15px]">
                <thead className="border-b border-rule">
                  <tr>
                    <th scope="col" className="w-[92px]"><span className="sr-only">Foto</span></th>
                    {th(t.offers.col.price, "pret_asc")}
                    {th(t.offers.col.gap, drops ? undefined : "valoare")}
                    {th(t.offers.col.home)}
                    {th(t.offers.col.sector)}
                    {th(t.offers.col.compared)}
                    {th(t.offers.col.days, "noi")}
                    {th(t.offers.col.change, "scadere")}
                  </tr>
                </thead>
                <tbody>
                  {res.items.map((x) => {
                    const v = verdictOf(lang, t, x);
                    const d = daysSince(x.first_seen);
                    const href = localize(lang, `/anunt/${x.id}`);
                    return (
                      <tr key={x.id} className="border-b border-rule last:border-b-0 hover:bg-paper">
                        <td className="py-2 pl-3"><Link href={href} tabIndex={-1} aria-hidden="true"><PhotoOrPlaceholder file={x.thumb} alt="" className="aspect-[4/3] w-[76px] rounded-md" /></Link></td>
                        <td className="whitespace-nowrap px-3"><span className="price money text-[19px]">{eur(x.price)}</span><span className="text-sm text-ink-2">{per(t, x.offer_type)}</span></td>
                        <td className="px-3">{v ? <GapBadge v={v} /> : <span className="text-ink-3">—</span>}</td>
                        <td className="px-3"><Link href={href} className="font-bold no-underline hover:underline">{facts(lang, t, x)}</Link></td>
                        <td className="px-3 text-ink-2">{zoneName(lang, x.zone)}</td>
                        <td className="money px-3 text-ink-2">{x.sim_n ? `${num(x.sim_n)} ${plural(lang, x.sim_n, t.common.ads)}` : "—"}</td>
                        <td className="money whitespace-nowrap px-3 text-ink-2">{d === null ? "—" : fmt(t.offers.daysVal, { n: d, days: plural(lang, d, t.common.days) })}</td>
                        <td className="money whitespace-nowrap px-3">{x.last_drop_amount ? <span className="font-bold text-tei">{fmt(t.offers.drop, { v: eur(x.last_drop_amount), d: shortDate(t, x.last_drop_date) })}</span> : <span className="text-ink-3">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={res.page} total={res.total} pageSize={res.pageSize} path={localize(lang, "/oferte")} params={keep} />
        </>
      )}
    </main>
  );
}
