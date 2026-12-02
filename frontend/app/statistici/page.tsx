import type { Metadata } from "next";
import Link from "next/link";
import ChangeFigure from "../components/ChangeFigure";
import TrendChart from "../components/TrendChart";
import { apiGet, type StatsResponse, type ZonesResponse } from "../lib/api";
import { eur, eurM2, num } from "../lib/format";

export const metadata: Metadata = {
  title: "Statistici imobiliare Chișinău",
  description: "Evoluția prețului pe m², a chiriilor și a ofertei de apartamente și case în Chișinău.",
};

const ROOMS_LABEL: Record<string, string> = { "1": "1 cameră", "2": "2 camere", "3": "3 camere", "4+": "4+ camere" };
const HOUSING_LABEL: Record<string, string> = { "Construcţii noi": "Construcție nouă", "Construcții noi": "Construcție nouă", Secundar: "Secundar" };

function SupplyBars({ data }: { data: StatsResponse["supply"] }) {
  const days = data.filter((d) => d.newCount > 0);
  if (days.length < 2) return <p className="text-sm text-ink-2">Încă nu sunt destule zile cu date.</p>;
  const W = 640, H = 120, B = 18;
  const max = Math.max(...data.map((d) => d.newCount));
  const bw = W / data.length;
  const last = data[data.length - 1]!;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Anunțuri noi pe zi, maxim ${num(max)}`}>
      {data.map((d, i) => {
        const h = max ? (d.newCount / max) * (H - B - 14) : 0;
        return <rect key={d.date} x={i * bw + 0.5} y={H - B - h} width={Math.max(bw - 1, 1)} height={h} fill="var(--ink-3)" />;
      })}
      <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="var(--rule)" />
      <text x="0" y="10" fontSize="11" fill="var(--ink-2)">max {num(max)} pe zi</text>
      <text x={W} y={H - 4} fontSize="11" fill="var(--ink-2)" textAnchor="end">azi: {num(last.newCount)}</text>
    </svg>
  );
}

export default async function StatsPage() {
  const [s, zones] = await Promise.all([apiGet<StatsResponse>("/stats"), apiGet<ZonesResponse>("/zones")]);
  const t = s.totals;
  const topZones = [...zones.zones].filter((z) => z.saleAvgM2).sort((a, b) => b.saleAvgM2! - a.saleAvgM2!);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-2xl sm:text-3xl">Piața din Chișinău</h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        Din anunțurile active de pe 999.md, citite în fiecare noapte. Un apartament republicat de mai multe ori e numărat o singură dată.
      </p>

      <dl className="panel mt-5 grid grid-cols-2 px-4 sm:grid-cols-4">
        {([
          ["Anunțuri active", num(t.active), `${num(t.sale)} vânzare, ${num(t.rent)} chirie`],
          ["Vânzare, medie", eurM2(t.saleAvgM2) || "—", <ChangeFigure key="c" value={t.change30dPct} />],
          ["Chirie, medie", t.rentAvg ? `${eur(t.rentAvg)}/lună` : "—", "apartamente"],
          ["Prețuri scăzute", num(t.dropsLast7Days), "în ultimele 7 zile"],
        ] as [string, string, React.ReactNode][]).map(([k, v, sub], i) => (
          <div key={k} className={`py-3 ${i % 2 ? "border-l border-rule pl-4" : ""} ${i === 2 ? "sm:border-l sm:pl-4" : ""}`}>
            <dt className="text-sm text-ink-2">{k}</dt>
            <dd className="money text-xl font-semibold">{v}</dd>
            <dd className="text-xs text-ink-2">{sub}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section className="panel p-4 sm:p-5">
          <h2 className="text-xl">Prețul pe m², vânzare</h2>
          <div className="mt-4">
            <TrendChart label="Preț pe m² la vânzare" format={(v) => eurM2(v)}
              data={s.trendSale.map((p) => ({ date: p.date, value: p.avgM2, estimated: p.estimated }))} />
          </div>
        </section>
        <section className="panel p-4 sm:p-5">
          <h2 className="text-xl">Chiria medie pe lună</h2>
          <div className="mt-4">
            <TrendChart label="Chiria medie" format={(v) => eur(v)}
              data={s.trendRent.map((p) => ({ date: p.date, value: p.avg, estimated: p.estimated }))} />
          </div>
        </section>
      </div>

      <section className="panel mt-5 p-4 sm:p-5">
        <h2 className="text-xl">După numărul de camere</h2>
        <table className="mt-3 w-full text-sm">
          <thead><tr className="border-b border-rule text-left text-ink-2">
            <th className="py-1.5 font-normal">Camere</th><th className="py-1.5 text-right font-normal">De vânzare</th>
            <th className="py-1.5 text-right font-normal">€/m²</th><th className="py-1.5 text-right font-normal">Chirie medie</th>
          </tr></thead>
          <tbody>
            {s.byRooms.map((r) => (
              <tr key={r.rooms_group} className="border-b border-rule">
                <td className="py-1.5">{ROOMS_LABEL[r.rooms_group] ?? r.rooms_group}</td>
                <td className="money py-1.5 text-right">{num(r.count)}</td>
                <td className="money py-1.5 text-right">{eurM2(r.saleAvgM2) || "—"}</td>
                <td className="money py-1.5 text-right">{r.rentAvg ? `${eur(r.rentAvg)}/lună` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section className="panel p-4 sm:p-5">
          <h2 className="text-xl">Bloc nou sau secundar</h2>
          <table className="mt-3 w-full text-sm">
            <tbody>
              {s.byHousing.map((h) => (
                <tr key={h.housing_type} className="border-b border-rule">
                  <td className="py-1.5">{HOUSING_LABEL[h.housing_type] ?? h.housing_type}</td>
                  <td className="money py-1.5 text-right text-ink-2">{num(h.count)} anunțuri</td>
                  <td className="money py-1.5 text-right font-medium">{eurM2(h.saleAvgM2) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel p-4 sm:p-5">
          <h2 className="text-xl">Case</h2>
          <dl className="mt-3 text-sm">
            {([
              ["Case active", num(s.houses.active)],
              ["Vânzare, medie", eur(s.houses.saleAvg) || "—"],
              ["Vânzare, €/m²", eurM2(s.houses.saleAvgM2) || "—"],
              ["Chirie, medie", s.houses.rentAvg ? `${eur(s.houses.rentAvg)}/lună` : "—"],
            ] as [string, string][]).map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-rule py-1.5">
                <dt>{k}</dt><dd className="money font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <Link href="/cauta?proprietate=case" className="mt-2 inline-block text-sm underline">Vezi casele</Link>
        </section>
      </div>

      <section className="panel mt-5 p-4 sm:p-5">
        <h2 className="text-xl">Anunțuri noi pe zi</h2>
        <div className="mt-4"><SupplyBars data={s.supply} /></div>
      </section>

      <section className="panel mt-5 p-4 sm:p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl">Zonele, de la cea mai scumpă</h2>
          <Link href="/zone" className="text-sm underline">Tabelul complet</Link>
        </div>
        <ol className="mt-2 text-sm">
          {topZones.map((z) => {
            const max = topZones[0]!.saleAvgM2!;
            return (
              <li key={z.slug} className="grid grid-cols-[8.5rem_1fr_5.5rem] items-center gap-3 border-b border-rule py-1.5">
                <Link href={`/zone/${z.slug}`} className="truncate hover:underline">{z.name}</Link>
                <span className="h-2 rounded-xs bg-rule/60"><span className="block h-full rounded-xs bg-ink" style={{ width: `${(z.saleAvgM2! / max) * 100}%` }} /></span>
                <span className="money text-right">{eurM2(z.saleAvgM2)}</span>
              </li>
            );
          })}
        </ol>
      </section>
    </main>
  );
}
