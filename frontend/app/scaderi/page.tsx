import type { Metadata } from "next";
import { Suspense } from "react";
import Badge from "../components/Badge";
import EmptyState from "../components/EmptyState";
import CardGrid from "../components/CardGrid";
import ListingCard from "../components/ListingCard";
import Pagination from "../components/Pagination";
import ParamSelect from "../components/ParamSelect";
import { apiGet, getFacets, type CardPage } from "../lib/api";
import { num, pct } from "../lib/format";
import { flat, one, pageParam, zonesParam, type SP } from "../lib/pageParams";

export const metadata: Metadata = {
  title: "Scăderi de preț",
  description: "Anunțurile de apartamente și case care și-au scăzut prețul în ultimele 30 de zile.",
};

const OFFERS: Record<string, string> = { vanzare: "sale", chirie: "rent" };
const KINDS: Record<string, string> = { apartament: "apartments", case: "houses" };
const MIN: Record<string, string> = { "5": "5", "10": "10" };

const pick = (table: Record<string, string>, v: string) => (Object.hasOwn(table, v) ? table[v] : undefined);

export default async function DropsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const params = {
    offer: pick(OFFERS, one(sp, "tip")),
    kind: pick(KINDS, one(sp, "proprietate")),
    zones: zonesParam(sp),
    minDropPct: pick(MIN, one(sp, "minim")),
    page: pageParam(sp),
  };
  const [drops, facets] = await Promise.all([
    apiGet<CardPage>("/price-drops", params),
    getFacets({ offer: params.offer, kind: params.kind, dropped: "1" }),
  ]);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-2xl sm:text-3xl">Prețuri scăzute</h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        Anunțuri încă active care și-au scăzut prețul în ultimele 30 de zile, cele mai recente primele.
        Republicările aceluiași apartament sunt socotite împreună.
      </p>

      <Suspense>
        <div className="panel mt-5 flex flex-wrap gap-x-5 gap-y-2 p-3 sm:p-4">
          <ParamSelect name="tip" label="Ofertă" allLabel="Vânzare și chirie" options={[["vanzare", "Vânzare"], ["chirie", "Chirie"]]} />
          <ParamSelect name="proprietate" label="Tip" allLabel="Toate" options={[["apartament", "Apartamente"], ["case", "Case"]]} />
          <ParamSelect name="zona" label="Zona" allLabel="Toate zonele"
            options={facets.zones.map((z) => [z.slug, `${z.name} (${num(z.count)})`])} />
          <ParamSelect name="minim" label="Scădere" allLabel="Oricât" options={[["5", "cel puțin 5%"], ["10", "cel puțin 10%"]]} />
        </div>
      </Suspense>
      <p className="py-4 text-ink-2"><span className="money text-lg font-bold text-ink">{num(drops.total)}</span> anunțuri cu prețul scăzut</p>

      {drops.items.length ? (
        <>
          <CardGrid>
            {drops.items.map((x, i) => {
              const before = x.price + (x.last_drop_amount ?? 0);
              const p = x.last_drop_amount ? (x.last_drop_amount / before) * 100 : null;
              return (
                <ListingCard key={x.id} item={x} priority={i < 4}
                  note={p !== null && p >= 1 ? <Badge tone="drop">−{pct(p)}</Badge> : undefined} />
              );
            })}
          </CardGrid>
          <Pagination page={drops.page} total={drops.total} pageSize={drops.pageSize} path="/scaderi" params={flat(sp)} />
        </>
      ) : (
        <EmptyState title="Nicio scădere de preț cu aceste filtre" action={{ href: "/scaderi", label: "Toate scăderile" }}>
          Prețurile se verifică în fiecare noapte; scăderile noi apar aici a doua zi dimineață.
        </EmptyState>
      )}
    </main>
  );
}
