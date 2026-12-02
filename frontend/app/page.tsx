import Link from "next/link";
import ChangeFigure from "./components/ChangeFigure";
import ListingCard from "./components/ListingCard";
import QuickSearch from "./components/QuickSearch";
import { apiGet, type CardPage, type StatsResponse, type ZonesResponse } from "./lib/api";
import { eur, eurM2, num } from "./lib/format";

export default async function Home() {
  const [stats, deals, drops, zones] = await Promise.all([
    apiGet<StatsResponse>("/stats"),
    apiGet<CardPage>("/deals", { offer: "sale", kind: "apartments", photos: "1", limit: "6" }),
    apiGet<CardPage>("/price-drops", { limit: "6" }),
    apiGet<ZonesResponse>("/zones"),
  ]);
  // Prefer deals with photos; until photos are scraped, show the deals anyway.
  const dealItems = deals.items.length
    ? deals.items
    : (await apiGet<CardPage>("/deals", { offer: "sale", kind: "apartments", limit: "6" })).items;
  const t = stats.totals;
  const zoneList = [...zones.zones].sort((a, b) => b.active - a.active);

  return (
    <main className="mx-auto max-w-7xl px-4 pb-10 pt-8 sm:px-6">
      <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr] lg:items-end">
        <h1 className="max-w-3xl text-4xl leading-[1.05] sm:text-5xl">
          Fiecare apartament și casă de pe 999.md, o singură dată, cu tot istoricul prețului.
        </h1>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div><dt className="text-ink-2">Anunțuri active în Chișinău</dt><dd className="money text-2xl font-semibold">{num(t.active)}</dd></div>
          <div><dt className="text-ink-2">Noi azi</dt><dd className="money text-2xl font-semibold">{num(t.newToday)}</dd></div>
          <div>
            <dt className="text-ink-2">Vânzare, medie</dt>
            <dd className="money text-2xl font-semibold">{eurM2(t.saleAvgM2) || "—"}</dd>
            <dd className="text-xs"><ChangeFigure value={t.change30dPct} /></dd>
          </div>
          <div><dt className="text-ink-2">Prețuri scăzute, 7 zile</dt><dd className="money text-2xl font-semibold">{num(t.dropsLast7Days)}</dd></div>
        </dl>
      </div>

      <div className="mt-8">
        <QuickSearch zones={zoneList.map((z) => ({ slug: z.slug, name: z.name }))} />
      </div>

      <div className="mt-12 grid gap-12 lg:grid-cols-[1.6fr_1fr]">
        <section>
          <div className="section-head flex items-baseline justify-between gap-3">
            <h2 className="text-2xl">Sub media zonei</h2>
            <Link href="/oferte" className="text-sm underline">Toate ofertele</Link>
          </div>
          <p className="mt-1 text-sm text-ink-2">Apartamente de vânzare cu prețul pe m² sub cel al anunțurilor comparabile din aceeași zonă.</p>
          <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
            {dealItems.map((x, i) => <ListingCard key={x.id} item={x} variant="tile" priority={i < 3} />)}
          </div>
        </section>

        <section>
          <div className="section-head flex items-baseline justify-between gap-3">
            <h2 className="text-2xl">Prețuri scăzute</h2>
            <Link href="/scaderi" className="text-sm underline">Toate</Link>
          </div>
          {drops.items.length ? (
            <div>{drops.items.map((x) => <ListingCard key={x.id} item={x} />)}</div>
          ) : (
            <p className="mt-3 text-sm text-ink-2">Nicio scădere de preț în ultimele 30 de zile.</p>
          )}
        </section>
      </div>

      <section className="mt-12">
        <div className="section-head flex items-baseline justify-between gap-3">
          <h2 className="text-2xl">Zonele din Chișinău</h2>
          <Link href="/zone" className="text-sm underline">Toate zonele</Link>
        </div>
        <ul className="mt-2 grid gap-x-8 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {zoneList.map((z) => (
            <li key={z.slug} className="flex items-baseline justify-between gap-3 border-b border-rule py-2">
              <Link href={`/zone/${z.slug}`} className="hover:underline">{z.name}</Link>
              <span className="money text-ink-2">
                {z.saleAvgM2 ? eurM2(z.saleAvgM2) : ""}{z.saleAvgM2 && z.rentAvg ? " · " : ""}{z.rentAvg ? `chirie ${eur(z.rentAvg)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
