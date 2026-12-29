import type { Metadata } from "next";
import Link from "../../components/Link";
import { notFound } from "next/navigation";
import ChangeFigure from "../../components/ChangeFigure";
import SectionHead from "../../components/SectionHead";
import CardGrid from "../../components/CardGrid";
import ListingCard from "../../components/ListingCard";
import TrendChart from "../../components/TrendChart";
import { ApiError, apiGet, type ZoneResponse } from "../../lib/api";
import { eur, eurM2, num } from "../../lib/format";
import { cityParam, type SP } from "../../lib/pageParams";
import { pageMeta } from "../../lib/seo";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SP> };

async function getZone(slug: string, city: string | undefined): Promise<ZoneResponse | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  try {
    return await apiGet<ZoneResponse>(`/zones/${slug}`, city ? { city } : {});
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const slug = (await params).slug;
  const city = cityParam(await searchParams);
  const z = await getZone(slug, city);
  if (!z) return { title: "Zonă" };
  return pageMeta("ro", {
    title: `Prețuri locuințe în ${z.zone.name}`,
    description: `${z.zone.name}: ${num(z.numbers.active)} anunțuri active${z.numbers.saleAvgM2 ? `, în medie ${eurM2(z.numbers.saleAvgM2)} la vânzare` : ""}${z.numbers.rentAvg ? `, chiria medie ${eur(z.numbers.rentAvg)}/lună` : ""}.`,
    path: `/zone/${slug}${city ? `?oras=${city}` : ""}`,
    russian: false,
  });
}

const ROOMS_LABEL: Record<string, string> = { "1": "1 cameră", "2": "2 camere", "3": "3 camere", "4+": "4+ camere" };

export default async function ZonePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const oras = cityParam(await searchParams);
  const z = await getZone(slug, oras);
  if (!z) notFound();
  const n = z.numbers;

  return (
    <main className="mx-auto max-w-6xl px-4 pb-10 pt-4 sm:px-6">
      <Link href="/zone" className="inline-flex min-h-10 items-center font-medium underline decoration-rule-strong underline-offset-4 hover:decoration-ink">← Toate zonele</Link>
      <h1 className="mt-2 text-2xl sm:text-3xl">{z.zone.name}</h1>
      <p className="mt-1 text-ink-2">{z.zone.city}</p>

      <dl className="panel mt-5 grid grid-cols-2 px-4 sm:grid-cols-4">
        {[
          ["Anunțuri active", num(n.active), null],
          ["Vânzare, medie", eurM2(n.saleAvgM2) || "—", <ChangeFigure key="c" value={n.change30dPct} />],
          ["Chirie, medie", n.rentAvg ? `${eur(n.rentAvg)}/lună` : "—", null],
        ].map(([k, v, extra], i) => (
          <div key={String(k)} className={`py-3 ${i ? "sm:border-l sm:border-rule sm:pl-4" : ""}`}>
            <dt className="text-sm text-ink-2">{k}</dt>
            <dd className="money text-xl font-semibold">{v}</dd>
            {extra && <dd className="text-xs">{extra}</dd>}
          </div>
        ))}
        <div className="py-3 sm:border-l sm:border-rule sm:pl-4">
          <dt className="text-sm text-ink-2">Caută aici</dt>
          <dd className="mt-1 flex gap-1.5">
            <Link className="chip min-h-9 text-sm" href={`/cauta?zona=${z.zone.slug}${oras ? `&oras=${oras}` : ""}&tip=chirie`}>Chirie</Link>
            <Link className="chip min-h-9 text-sm" href={`/cauta?zona=${z.zone.slug}${oras ? `&oras=${oras}` : ""}&tip=vanzare`}>Vânzare</Link>
          </dd>
        </div>
      </dl>

      <section className="mt-10">
        <h2 className="text-xl">Prețul pe m² la vânzare, ultimele 90 de zile</h2>
        <div className="mt-4">
          <TrendChart label={`Preț pe m² în ${z.zone.name}`} format={(v) => eurM2(v)}
            data={z.trend.map((t) => ({ date: t.date, value: t.avgM2, estimated: t.estimated }))} />
        </div>
      </section>

      {z.byRooms.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl">După numărul de camere</h2>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="border-b border-rule text-left text-ink-2">
              <th className="py-1.5 font-normal">Camere</th><th className="py-1.5 text-right font-normal">De vânzare</th>
              <th className="py-1.5 text-right font-normal">€/m²</th><th className="py-1.5 text-right font-normal">Chirie medie</th>
            </tr></thead>
            <tbody>
              {z.byRooms.map((r) => (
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
      )}

      {z.deals.length > 0 && (
        <section className="mt-10">
          <SectionHead title="Sub media zonei" href={`/oferte?zona=${z.zone.slug}${oras ? `&oras=${oras}` : ""}`} />
          <CardGrid>{z.deals.map((x) => <ListingCard key={x.id} item={x} />)}</CardGrid>
        </section>
      )}

      {z.newest.length > 0 && (
        <section className="mt-10">
          <SectionHead title="Cele mai noi" href={`/cauta?zona=${z.zone.slug}${oras ? `&oras=${oras}` : ""}`} />
          <CardGrid>{z.newest.map((x) => <ListingCard key={x.id} item={x} />)}</CardGrid>
        </section>
      )}
    </main>
  );
}
