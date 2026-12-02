import Link from "next/link";
import CardGrid from "./components/CardGrid";
import ListingCard from "./components/ListingCard";
import PriceMeter from "./components/PriceMeter";
import QuickSearch from "./components/QuickSearch";
import SectionHead from "./components/SectionHead";
import { apiGet, type CardPage, type StatsResponse, type ZonesResponse } from "./lib/api";
import { eur, eurM2, num } from "./lib/format";

/** Photos first; until a listing set has photos, show it anyway. */
async function withPhotos(path: string, params: Record<string, string>): Promise<CardPage["items"]> {
  const first = await apiGet<CardPage>(path, { ...params, photos: "1" });
  if (first.items.length >= Number(params.limit ?? 0)) return first.items;
  return (await apiGet<CardPage>(path, params)).items;
}

const SHORTCUTS: [string, string][] = [
  ["/cauta?tip=chirie&proprietate=apartament&camere=1", "Chirie, 1 cameră"],
  ["/cauta?tip=chirie&proprietate=apartament&camere=2", "Chirie, 2 camere"],
  ["/cauta?tip=chirie&pret_max=300", "Chirie până la 300 €"],
  ["/cauta?tip=vanzare&proprietate=apartament&pret_max=60000", "Apartamente sub 60.000 €"],
  ["/cauta?tip=vanzare&proprietate=apartament&fond=nou", "Bloc nou"],
  ["/cauta?tip=vanzare&proprietate=case", "Case de vânzare"],
  ["/cauta?tip=zi", "Chirie pe zi"],
];

export default async function Home() {
  const [stats, zones, newest, drops, deals] = await Promise.all([
    apiGet<StatsResponse>("/stats"),
    apiGet<ZonesResponse>("/zones"),
    withPhotos("/listings", { limit: "8" }),
    withPhotos("/price-drops", { limit: "4" }),
    withPhotos("/deals", { offer: "sale", kind: "apartments", limit: "4" }),
  ]);
  const t = stats.totals;
  const zoneList = [...zones.zones].sort((a, b) => b.active - a.active);

  return (
    <main>
      <section className="border-b border-rule bg-sheet">
        <div className="mx-auto max-w-7xl px-4 pb-8 pt-7 sm:px-6 sm:pb-10 sm:pt-10">
          <h1 className="text-[1.75rem] sm:text-4xl">Apartamente și case în Moldova</h1>
          <p className="mt-2 max-w-2xl text-ink-2 sm:text-lg">
            <span className="money font-semibold text-ink">{num(t.active)}</span> anunțuri de pe 999.md, fără dubluri,
            cu istoricul prețului. Actualizat în fiecare zi.
          </p>
          <div className="mt-6">
            <QuickSearch zones={zoneList.map((z) => ({ slug: z.slug, name: z.name }))} />
          </div>
          <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {SHORTCUTS.map(([href, label]) => (
              <Link key={href} href={href} className="chip text-sm">{label}</Link>
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-12 px-4 py-10 sm:px-6">
        <section>
          <SectionHead title="Anunțuri noi" sub={t.newToday ? `${num(t.newToday)} apărute azi` : undefined} href="/cauta" />
          <CardGrid>{newest.map((x, i) => <ListingCard key={x.id} item={x} priority={i < 4} />)}</CardGrid>
        </section>

        {drops.length > 0 && (
          <section>
            <SectionHead title="Și-au scăzut prețul" sub={`${num(t.dropsLast7Days)} scăderi de preț în ultimele 7 zile`} href="/scaderi" />
            <CardGrid>{drops.map((x) => <ListingCard key={x.id} item={x} />)}</CardGrid>
          </section>
        )}

        {deals.length > 0 && (
          <section>
            <SectionHead title="Sub prețul pieței" sub="Apartamente de vânzare mai ieftine pe m² decât cele asemănătoare din aceeași zonă." href="/oferte" />
            <CardGrid>{deals.map((x) => <ListingCard key={x.id} item={x} />)}</CardGrid>
          </section>
        )}

        <section>
          <SectionHead title="Prețuri medii în Chișinău" href="/zone" link="Toate zonele" />
          <div className="panel overflow-hidden">
            <table className="w-full text-left text-[0.95rem]">
              <thead className="bg-paper text-sm text-ink-2">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Zona</th>
                  <th className="px-4 py-2.5 text-right font-medium">Chirie medie</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Vânzare, €/m²</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">Anunțuri</th>
                </tr>
              </thead>
              <tbody>
                {zoneList.slice(0, 10).map((z) => (
                  <tr key={z.slug} className="border-t border-rule">
                    <td className="px-4 py-2.5"><Link href={`/zone/${z.slug}`} className="font-medium underline decoration-rule-strong underline-offset-4 hover:decoration-ink">{z.name}</Link></td>
                    <td className="money px-4 py-2.5 text-right">{z.rentAvg ? `${eur(z.rentAvg)}/lună` : "—"}</td>
                    <td className="money hidden px-4 py-2.5 text-right sm:table-cell">{z.saleAvgM2 ? eurM2(z.saleAvgM2) : "—"}</td>
                    <td className="money hidden px-4 py-2.5 text-right text-ink-2 md:table-cell">{num(z.active)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="grid gap-6 border-t border-rule pt-8 md:grid-cols-[1fr_1.1fr] md:items-center">
          <div className="max-w-md">
            <h2 className="text-xl sm:text-2xl">E un preț bun?</h2>
            <p className="mt-2 text-ink-2">
              Sub fiecare anunț vezi unde se află prețul față de anunțurile asemănătoare din aceeași zonă:
              același tip, același număr de camere. Același apartament publicat de mai multe ori apare o singură dată,
              cu tot istoricul prețului.
            </p>
          </div>
          <div className="panel grid gap-5 p-5 sm:grid-cols-3">
            {[18, 2, -12].map((d) => <PriceMeter key={d} discountPct={d} />)}
          </div>
        </section>
      </div>
    </main>
  );
}
