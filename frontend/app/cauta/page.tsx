import type { Metadata } from "next";
import { Suspense } from "react";
import EmptyState from "../components/EmptyState";
import CardGrid from "../components/CardGrid";
import ListingCard from "../components/ListingCard";
import Pagination from "../components/Pagination";
import { apiGet, getFacets, type CardPage, type MapPoints } from "../lib/api";
import { toApiParams } from "../lib/search";
import SearchShell from "./SearchShell";
import MapLoader from "./MapLoader";

export const metadata: Metadata = {
  title: "Caută apartamente și case",
  description: "Toate anunțurile de pe 999.md fără dubluri, cu filtre pe zonă, preț, etaj, teren și istoricul prețului.",
};

type SP = Record<string, string | string[] | undefined>;

const HOUSES = new Set(["houses", "house", "duplex", "townhouse"]);

/** "Apartamente de închiriat", "Case de vânzare", … from the chosen filters. */
function searchTitle(api: Record<string, string>): string {
  const what = HOUSES.has(api.kind ?? "") ? "Case" : api.kind === "room" ? "Camere" : api.kind === "apartment" ? "Apartamente" : "Apartamente și case";
  if (api.offer === "rent") return `${what} de închiriat`;
  if (api.offer === "daily") return `${what} de închiriat pe zi`;
  if (api.offer === "sale") return `${what} de vânzare`;
  return what === "Apartamente și case" ? "Toate anunțurile" : what;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const api = toApiParams(sp);
  const view = api.view ?? "grid";
  const { view: _v, page: _p, sort: _s, ...facetParams } = api;

  const [results, facets, map] = await Promise.all([
    view === "map" ? null : apiGet<CardPage>("/listings", { ...api, view: undefined }),
    getFacets(facetParams),
    view === "map" ? apiGet<MapPoints>("/listings", { ...api, view: "map" }) : null,
  ]);
  const total = results?.total ?? (map ? map.total + map.withoutCoords : 0);

  const urlParams: Record<string, string> = Object.fromEntries(
    Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : Array.isArray(v) && v[0] ? [[k, v[0]]] : [])),
  );

  return (
    <main className="mx-auto max-w-7xl px-4 pb-10 pt-5 sm:px-6">
      <h1 className="mb-4 text-2xl sm:text-3xl">
        {searchTitle(api)}
        {!api.city && <span className="font-medium text-ink-2"> în Chișinău</span>}
      </h1>
      <Suspense>
        <SearchShell facets={facets} total={total}>
          {map ? (
            <MapLoader data={map} />
          ) : results && results.items.length > 0 ? (
            <>
              {view === "grid" ? (
                <CardGrid narrow className="pt-4">
                  {results.items.map((x, i) => <ListingCard key={x.id} item={x} priority={i < 3} />)}
                </CardGrid>
              ) : (
                <div className="space-y-2.5 pt-4">{results.items.map((x, i) => <ListingCard key={x.id} item={x} variant="row" priority={i < 4} />)}</div>
              )}
              <Pagination page={results.page} total={results.total} pageSize={results.pageSize} path="/cauta" params={urlParams} />
            </>
          ) : (
            <div className="pt-4">
              <EmptyState title="Niciun anunț cu filtrele astea" action={{ href: "/cauta", label: "Șterge toate filtrele" }}>
                Încearcă fără ultimul filtru adăugat sau într-o zonă vecină.
              </EmptyState>
            </div>
          )}
        </SearchShell>
      </Suspense>
    </main>
  );
}
