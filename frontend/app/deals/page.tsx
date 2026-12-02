"use client";

import { useEffect, useMemo, useState } from "react";
import { houseDetails, kindLabel } from "../lib/property";

type OfferType = "De închiriat lunar" | "Vând" | "Case";

type Deal = {
  id: string;
  zone: string;
  rooms: number | null;
  m2: number;
  price_per_m2: number;
  price: number;
  property_kind?: string;
  land_area?: number | null;
  levels?: number | null;
  zone_avg_price_per_m2?: number;
  discount_pct?: number;
};

const FILTERS: Array<{ label: string; value: OfferType }> = [
  { label: "Chirie", value: "De închiriat lunar" },
  { label: "Vânzare", value: "Vând" },
  { label: "Case", value: "Case" },
];

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";


export default function DealsPage() {
  const [filter, setFilter] = useState<OfferType>("Vând");
  const [deals, setDeals] = useState({
    averageVanzare: "",
    averageChirie: "",
    dealsVanzare: [],
    dealsChirie: [],
    dealsCase: [],
  });
  useEffect(() => {
    async function getData() {
      const res = await fetch(`${API_URL}/deals`);
      const data = await res.json();
      setDeals(data);
    }
    getData();
  }, []);

  const filtered = useMemo(() => {
    if (filter === "De închiriat lunar") {
      return deals.dealsChirie;
    }
    if (filter === "Case") {
      return deals.dealsCase ?? [];
    }
    return deals.dealsVanzare;
  }, [filter, deals]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
      <div className="mb-10">
        <p className="font-mono text-xs uppercase tracking-widest text-accent">
          actualizat zilnic
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide sm:text-4xl md:text-5xl">
          OFERTE BOMBĂ
        </h1>
        <p className="mt-3 max-w-md font-body text-sm text-text/70">
          Anunțuri de chirie și vânzare unde prețul a scăzut față de ultima
          verificare. Sortate după mărimea scăderii.
        </p>
      </div>

      <div className="mb-8 flex flex-wrap gap-px bg-line">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`flex-1 px-4 py-2 font-mono text-xs uppercase tracking-widest sm:flex-none ${
              filter === f.value
                ? "bg-accent text-bg"
                : "bg-panel text-text/70 hover:text-text"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((deal: Deal) => (
          <a key={deal.id} href={`/listings/${deal.id}`}>
            <div className="bg-panel p-4 transition hover:bg-bg sm:p-6">
              <div className="flex items-baseline justify-between">
                <p className="font-mono text-[11px] uppercase tracking-widest text-text/40">
                  {filter === "Case" ? "Vând" : filter}
                </p>
                {deal.discount_pct !== undefined && (
                  <p className="font-mono text-xs text-accent">
                    −{Math.round(Number(deal.discount_pct))}%
                  </p>
                )}
              </div>
              <h3 className="mt-2 font-body text-lg font-bold">
                {kindLabel(deal.property_kind, deal.rooms)}, {deal.zone}
              </h3>
              <p className="mt-4 font-mono text-2xl">{deal.price} €</p>
              <p className="font-mono text-xs text-text/50">
                {deal.price_per_m2} €/m² · {deal.m2} m²
                {filter === "Case" && houseDetails(deal.land_area, deal.levels)
                  ? ` · ${houseDetails(deal.land_area, deal.levels)}`
                  : ""}
              </p>
              {deal.zone_avg_price_per_m2 !== undefined && (
                <p className="mt-1 font-mono text-xs text-text/50">
                  față de media zonei {deal.zone}: {Math.round(Number(deal.zone_avg_price_per_m2))} €/m²
                </p>
              )}
            </div>
          </a>
        ))}

        {filtered.length === 0 && (
          <div className="col-span-full px-6 py-12 text-center font-body text-sm text-text/50">
            Nicio ofertă în această categorie momentan.
          </div>
        )}
      </div>
    </main>
  );
}
