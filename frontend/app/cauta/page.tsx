import type { Metadata } from "next";
import { Suspense } from "react";
import EmptyState from "../components/EmptyState";
import Pagination from "../components/Pagination";
import { apiGet, getFacets, type CardPage, type MapPoints } from "../lib/api";
import { localize, type Dict } from "../lib/i18n";
import { getT } from "../lib/i18n/server";
import { toApiParams } from "../lib/search";
import { pageMeta } from "../lib/seo";
import SearchShell from "./SearchShell";
import Results from "./MapLoader";

type SP = Record<string, string | string[] | undefined>;

const HOUSES = new Set(["houses", "house", "duplex", "townhouse"]);

function searchTitle(t: Dict, api: Record<string, string>): string {
  if (api.offer === "rent") return t.search.title.rent;
  if (api.offer === "daily") return t.search.title.daily;
  if (api.offer === "sale") return HOUSES.has(api.kind ?? "") ? t.search.title.houses : t.search.title.sale;
  return t.search.title.all;
}

/** Query keys that make a search page worth indexing on its own; anything else is a filtered view. */
const INDEXED = ["tip", "proprietate", "zona", "oras"];

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const { lang, t } = await getT();
  const sp = await searchParams;
  const keep = new URLSearchParams();
  for (const k of INDEXED) { const v = sp[k]; if (typeof v === "string" && v) keep.set(k, v); }
  const extra = Object.keys(sp).some((k) => !INDEXED.includes(k) && k !== "pagina");
  const q = keep.toString();
  return pageMeta(lang, {
    title: `${searchTitle(t, toApiParams(sp))}${t.search.inCity}`,
    description: t.meta.description,
    path: `/cauta${q ? `?${q}` : ""}`,
    noindex: extra,
  });
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { lang, t } = await getT();
  const api = toApiParams(sp);
  const mapOnly = api.view === "map";
  const { view: _v, page: _p, sort: _s, ...facetParams } = api;

  const [results, facets, map] = await Promise.all([
    apiGet<CardPage>("/listings", { ...api, view: undefined, limit: "24" }),
    getFacets(facetParams),
    apiGet<MapPoints>("/listings", { ...api, view: "map" }).catch(() => null),
  ]);

  const urlParams: Record<string, string> = Object.fromEntries(
    Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : Array.isArray(v) && v[0] ? [[k, v[0]]] : [])),
  );

  return (
    <main className="mx-auto max-w-[1400px] px-4 pb-10 pt-5 sm:px-6">
      <h1 className="mb-4 text-[28px] sm:text-[32px]">
        {searchTitle(t, api)}
        {!api.city && <span className="font-normal text-ink-2">{t.search.inCity}</span>}
      </h1>
      <Suspense>
        <SearchShell facets={facets} total={results.total}>
          {results.items.length > 0 ? (
            <Results items={results.items} map={map} mapOnly={mapOnly}>
              <Pagination page={results.page} total={results.total} pageSize={results.pageSize} path={localize(lang, "/cauta")} params={urlParams} />
            </Results>
          ) : (
            <div className="pt-4">
              <EmptyState title={t.search.empty} action={{ href: localize(lang, "/cauta"), label: t.search.emptyAction }}>
                {t.search.emptyBody}
              </EmptyState>
            </div>
          )}
        </SearchShell>
      </Suspense>
    </main>
  );
}
