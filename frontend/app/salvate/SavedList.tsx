"use client";

import Link from "../components/Link";
import { useEffect, useState } from "react";
import EmptyState from "../components/EmptyState";
import ListingCard from "../components/ListingCard";
import type { CardItem, DetailResponse, ListingDetail } from "../lib/api";
import { eur, eurM2, listingLine, pct, relDate } from "../lib/format";
import { MOVE_SAVED_URL, OLD_HOST, movedIds } from "../lib/oldHost";
import { addSaved, removeSaved, replaceSaved, savedNow, useSaved } from "../lib/saved";
import { SITE_URL } from "../lib/seo";

type Row = { id: number; state: "ok"; item: ListingDetail } | { id: number; state: "gone" } | { id: number; state: "error" };
type Loaded = { from: number; row: Row };
const MAX_COMPARE = 4;

/** Loads one saved id; a repost resolves to its apartment (row keyed by the apartment's id). */
async function load(id: number, depth = 0): Promise<Row> {
  try {
    const res = await fetch(`/api/listing/${id}`);
    if (res.status === 404) return { id, state: "gone" };
    if (!res.ok) return { id, state: "error" };
    const data = (await res.json()) as DetailResponse;
    if ("redirectTo" in data) {
      if (depth > 2 || !data.redirectTo) return { id, state: "gone" };
      return load(data.redirectTo, depth + 1);
    }
    return { id: data.listing.id, state: "ok", item: data.listing };
  } catch {
    return { id, state: "error" };
  }
}

export default function SavedList() {
  const ids = useSaved();
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [compare, setCompare] = useState<number[]>([]);
  const [ready, setReady] = useState(false);

  // Moving saved ads from the old address: there, send the ids along; here, keep them.
  useEffect(() => {
    if (window.location.host === OLD_HOST) {
      const saved = savedNow();
      window.location.replace(`${SITE_URL}/salvate${saved.length ? `#s=${saved.join(",")}` : ""}`);
      return;
    }
    const moved = movedIds(window.location.hash);
    if (!moved.length) return;
    addSaved(moved);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const missing = ids.filter((id) => !rows[id]);
    if (!missing.length) {
      setReady(true);
      return;
    }
    Promise.all(missing.map(async (id): Promise<Loaded> => ({ from: id, row: await load(id) }))).then((loaded) => {
      if (cancelled) return;
      setRows((r) => ({ ...r, ...Object.fromEntries(loaded.map((x) => [x.row.id, x.row])) }));
      setReady(true);
      // Swap reposts for their apartment in one write, after every load finished.
      replaceSaved(new Map(loaded.filter((x) => x.row.id !== x.from).map((x) => [x.from, x.row.id])));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  if (!ids.length) {
    return (
      <div className="mt-6">
        <EmptyState title="Nu ai salvat încă nimic" action={{ href: "/cauta", label: "Caută anunțuri" }}>
          Apasă inimioara de pe orice anunț ca să-l găsești aici mai târziu.
        </EmptyState>
        <p className="mt-4 text-sm text-ink-2">
          Ai salvat anunțuri pe adresa veche a site-ului? <a className="underline" href={MOVE_SAVED_URL}>Adu-le aici</a>
        </p>
      </div>
    );
  }
  if (!ready) return <p className="mt-6 text-ink-2">Se încarcă…</p>;

  const list = ids.map((id) => rows[id]).filter((r): r is Row => !!r);
  const chosen = compare.map((id) => rows[id]).filter((r): r is Extract<Row, { state: "ok" }> => r?.state === "ok");

  return (
    <div className="mt-6">
      {chosen.length >= 2 && <Compare items={chosen.map((c) => c.item)} />}
      <p className="mb-3 text-sm text-ink-2">Bifează 2–{MAX_COMPARE} anunțuri ca să le compari unul lângă altul.</p>
      <div className="space-y-2.5">
        {list.map((r) =>
          r.state === "ok" ? (
            <div key={r.id} className="grid grid-cols-[auto_1fr] items-start gap-2">
              <label className="flex min-h-11 min-w-8 cursor-pointer items-center justify-center pt-1" title="Compară">
                <input type="checkbox" className="size-5" aria-label="Adaugă la comparație"
                  checked={compare.includes(r.id)}
                  disabled={!compare.includes(r.id) && compare.length >= MAX_COMPARE}
                  onChange={() => setCompare((c) => (c.includes(r.id) ? c.filter((x) => x !== r.id) : [...c, r.id]))} />
              </label>
              <ListingCard item={r.item as CardItem} variant="row" />
            </div>
          ) : (
            <div key={r.id} className="panel flex items-center justify-between gap-3 p-4 text-sm">
              <span className="text-ink-2">
                {r.state === "gone" ? `Anunțul #${r.id} nu mai există.` : `Anunțul #${r.id} nu s-a putut încărca acum.`}
              </span>
              <button type="button" className="underline" onClick={() => removeSaved(r.id)}>Scoate din listă</button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function Compare({ items }: { items: ListingDetail[] }) {
  const rows: [string, (x: ListingDetail) => React.ReactNode][] = [
    ["Preț", (x) => <span className="font-semibold">{eur(x.price)}{x.offer_type === "Vând" ? "" : "/lună"}</span>],
    ["€/m²", (x) => eurM2(x.price_per_m2) || "—"],
    ["Descriere", (x) => listingLine(x)],
    ["Față de zonă", (x) => (x.discount_pct === null ? "—" : x.discount_pct > 0 ? `${pct(x.discount_pct)} sub medie` : `${pct(-x.discount_pct)} peste medie`)],
    ["Ultima schimbare", (x) => (x.last_drop_amount ? `−${eur(x.last_drop_amount)} ${relDate(x.last_drop_date)}` : "—")],
    ["Stare", (x) => (x.active ? "activ" : "retras")],
  ];
  return (
    <section className="panel mb-6 overflow-x-auto p-4">
      <h2 className="text-xl">Comparație</h2>
      <table className="mt-3 w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="border-b border-rule text-left">
            <th className="w-32 py-2" />
            {items.map((x) => <th key={x.id} className="py-2 pr-3 font-medium"><Link href={`/anunt/${x.id}`} className="underline">#{x.id}</Link></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, f]) => (
            <tr key={k} className="border-b border-rule align-top">
              <th className="py-2 pr-3 text-left font-normal text-ink-2">{k}</th>
              {items.map((x) => <td key={x.id} className="money py-2 pr-3">{f(x)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
