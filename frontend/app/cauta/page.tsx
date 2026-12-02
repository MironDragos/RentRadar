import type { Metadata } from "next";
import { Suspense } from "react";
import EmptyState from "../components/EmptyState";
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

export default async function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const api = toApiParams(sp);
  const view = api.view ?? "list";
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
    <main className="mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="mb-5 text-3xl sm:text-4xl">Caută</h1>
      <Suspense>
        <SearchShell facets={facets} total={total}>
          {map ? (
            <MapLoader data={map} />
          ) : results && results.items.length > 0 ? (
            <>
              {view === "grid" ? (
                <div className="grid grid-cols-1 gap-x-5 gap-y-8 pt-4 sm:grid-cols-2 xl:grid-cols-3">
                  {results.items.map((x, i) => <ListingCard key={x.id} item={x} variant="tile" priority={i < 3} />)}
                </div>
              ) : (
                <div>{results.items.map((x, i) => <ListingCard key={x.id} item={x} priority={i < 4} />)}</div>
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
