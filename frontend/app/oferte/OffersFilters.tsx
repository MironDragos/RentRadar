"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "../lib/i18n/client";

type Zone = { slug: string; name: string };

/** Sector, rooms, max price, minimum discount and sort; every change updates the URL. */
export default function OffersFilters({ zones, drops }: { zones: Zone[]; drops: boolean }) {
  const { t, href } = useT();
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [price, setPrice] = useState(sp.get("pret_max") ?? "");
  const set = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v); else q.delete(k);
    q.delete("pagina");
    start(() => router.push(href(`/oferte?${q.toString()}`), { scroll: false }));
  };
  const sorts = Object.entries(t.offers.sorts).filter(([k]) => !drops || k === "scadere" || k === "noi");
  const label = "flex flex-col gap-1 text-sm text-ink-2";
  return (
    <div className={`grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
      <label className={label}>{t.offers.sector}
        <select className="field w-full text-ink sm:w-auto sm:min-w-40" value={sp.get("zona") ?? ""} onChange={(e) => set("zona", e.target.value || null)}>
          <option value="">{t.common.wholeCity}</option>
          {zones.map((z) => <option key={z.slug} value={z.slug}>{z.name}</option>)}
        </select>
      </label>
      <label className={label}>{t.offers.rooms}
        <select className="field w-full text-ink sm:w-auto" value={sp.get("camere") ?? ""} onChange={(e) => set("camere", e.target.value || null)}>
          <option value="">{t.common.any}</option>
          {["1", "2", "3", "4"].map((r) => <option key={r} value={r}>{r === "4" ? "4+" : r}</option>)}
        </select>
      </label>
      <form className={label} onSubmit={(e) => { e.preventDefault(); set("pret_max", price.replace(/\D/g, "") || null); }}>
        <span>{t.offers.maxPrice}</span>
        <span className="flex gap-1.5">
          <input className="field w-full text-ink sm:w-28" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)}
            onBlur={() => price !== (sp.get("pret_max") ?? "") && set("pret_max", price.replace(/\D/g, "") || null)} aria-label={t.offers.maxPrice} placeholder="€" />
        </span>
      </form>
      {!drops && (
        <label className={label}>{t.offers.minDiscount}
          <select className="field w-full text-ink sm:w-auto" value={sp.get("reducere_min") ?? ""} onChange={(e) => set("reducere_min", e.target.value || null)}>
            <option value="">{t.offers.anyDiscount}</option>
            {["10", "20", "30"].map((d) => <option key={d} value={d}>−{d}%</option>)}
          </select>
        </label>
      )}
      <label className={`${label} col-span-2 sm:ml-auto`}>{t.offers.sort}
        <select className="field w-full text-ink sm:w-auto" value={sp.get("sort") ?? (drops ? "scadere" : "noi")} onChange={(e) => set("sort", e.target.value)}>
          {sorts.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
    </div>
  );
}
