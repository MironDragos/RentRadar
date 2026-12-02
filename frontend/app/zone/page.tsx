import type { Metadata } from "next";
import Link from "next/link";
import ChangeFigure from "../components/ChangeFigure";
import { apiGet, type ZonesResponse } from "../lib/api";
import { eur, eurM2, num } from "../lib/format";
import { one, type SP } from "../lib/pageParams";

export const metadata: Metadata = {
  title: "Zone din Chișinău",
  description: "Prețul mediu pe m², chiria medie și evoluția pe 30 de zile pentru fiecare zonă din Chișinău.",
};

const COLS: [string, string, (z: ZonesResponse["zones"][number]) => number | null][] = [
  ["anunturi", "Anunțuri active", (z) => z.active],
  ["pret", "Vânzare, €/m²", (z) => z.saleAvgM2],
  ["chirie", "Chirie medie", (z) => z.rentAvg],
  ["evolutie", "30 de zile", (z) => z.change30dPct],
];

export default async function ZonesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const data = await apiGet<ZonesResponse>("/zones");
  const sortKey = COLS.some((c) => c[0] === one(sp, "sort")) ? one(sp, "sort") : "anunturi";
  const asc = one(sp, "ordine") === "asc";
  const get = COLS.find((c) => c[0] === sortKey)![2];
  const rows = [...data.zones].sort((a, b) => {
    const va = get(a), vb = get(b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return asc ? va - vb : vb - va;
  });

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-3xl sm:text-4xl">Zone din Chișinău</h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        Medii calculate din anunțurile active de apartamente, fără dubluri și fără prețuri evident greșite.
        Apasă pe un titlu de coloană ca să ordonezi.
      </p>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="border-b-2 border-rule-strong text-left">
              <th className="py-2 font-semibold">Zona</th>
              {COLS.map(([k, label]) => {
                const on = k === sortKey;
                const next = on && !asc ? "asc" : "desc";
                return (
                  <th key={k} className="py-2 text-right font-semibold" aria-sort={on ? (asc ? "ascending" : "descending") : "none"}>
                    <Link href={`/zone?sort=${k}${next === "asc" ? "&ordine=asc" : ""}`} className="hover:underline">
                      {label}{on ? (asc ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((z) => (
              <tr key={z.slug} className="border-b border-rule hover:bg-sheet">
                <td className="py-2"><Link href={`/zone/${z.slug}`} className="font-medium underline-offset-2 hover:underline">{z.name}</Link></td>
                <td className="money py-2 text-right">{num(z.active)}</td>
                <td className="money py-2 text-right">{eurM2(z.saleAvgM2) || "—"}</td>
                <td className="money py-2 text-right">{z.rentAvg ? `${eur(z.rentAvg)}/lună` : "—"}</td>
                <td className="money py-2 text-right">{z.change30dPct === null ? "—" : <ChangeFigure value={z.change30dPct} suffix="" />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.other.zones > 0 && (
        <p className="mt-3 text-sm text-ink-2">
          Alte {num(data.other.zones)} localități au sub 20 de anunțuri ({num(data.other.active)} în total); le găsești în{" "}
          <Link href="/cauta" className="underline">căutare</Link>.
        </p>
      )}
    </main>
  );
}
