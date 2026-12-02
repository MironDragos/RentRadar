import type { Metadata } from "next";
import { Suspense } from "react";
import EmptyState from "../components/EmptyState";
import CardGrid from "../components/CardGrid";
import ListingCard from "../components/ListingCard";
import { dealReference } from "../lib/deals";
import Pagination from "../components/Pagination";
import ParamSelect from "../components/ParamSelect";
import Tabs from "../components/Tabs";
import { apiGet, getFacets, type CardPage } from "../lib/api";
import { num } from "../lib/format";
import { flat, one, pageParam, zonesParam, type SP } from "../lib/pageParams";

export const metadata: Metadata = {
  title: "Oferte sub media zonei",
  description: "Apartamente și case cu prețul pe m² sub media anunțurilor comparabile din aceeași zonă.",
};

const TABS: Record<string, { label: string; params: Record<string, string> }> = {
  vanzare: { label: "Apartamente de vânzare", params: { offer: "sale", kind: "apartments" } },
  chirie: { label: "Apartamente de închiriat", params: { offer: "rent", kind: "apartments" } },
  case: { label: "Case de vânzare", params: { offer: "sale", kind: "houses" } },
};

export default async function DealsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = Object.hasOwn(TABS, one(sp, "tab")) ? one(sp, "tab") : "vanzare";
  const base = TABS[tab]!.params;
  const [deals, facets] = await Promise.all([
    apiGet<CardPage>("/deals", { ...base, zones: zonesParam(sp), page: pageParam(sp) }),
    getFacets({ ...base, belowAvg: "1" }),
  ]);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-2xl sm:text-3xl">Sub prețul pieței</h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        Anunțuri cu prețul pe m² mai mic decât media celor asemănătoare (aceeași zonă, același tip și număr de camere).
        Comparăm doar cu cel puțin 10 anunțuri și ignorăm prețurile evident greșite.
      </p>

      <div className="mt-6">
        <Tabs path="/oferte" name="tab" current={tab} tabs={Object.entries(TABS).map(([k, v]) => [k, v.label])} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <p className="text-ink-2"><span className="money text-lg font-bold text-ink">{num(deals.total)}</span> anunțuri</p>
        <Suspense>
          <ParamSelect name="zona" label="Zona" allLabel="Toate zonele"
            options={facets.zones.map((z) => [z.slug, `${z.name} (${num(z.count)})`])} />
        </Suspense>
      </div>

      {deals.items.length ? (
        <>
          <CardGrid>
            {deals.items.map((x, i) => (
              <ListingCard key={x.id} item={x} priority={i < 4} showDiscount={false}
                note={dealReference(x) ? <span className="tag tag-drop whitespace-normal">{dealReference(x)}</span> : undefined} />
            ))}
          </CardGrid>
          <Pagination page={deals.page} total={deals.total} pageSize={deals.pageSize} path="/oferte" params={flat(sp)} />
        </>
      ) : (
        <EmptyState title="Nicio ofertă aici acum" action={{ href: "/oferte", label: "Vezi toate ofertele" }}>
          În zona aleasă nu e niciun anunț sub media comparabilelor, sau zona are prea puține anunțuri pentru o medie.
        </EmptyState>
      )}
    </main>
  );
}
