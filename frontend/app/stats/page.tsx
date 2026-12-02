"use client";

import PriceChartSection from "../components/PriceChartSection";
import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export default function StatsPage() {
  const [overView, setOverView] = useState({
    totalListings: "",
    totalChirie: "",
    totalVanzare: "",
    avgPriceChirie: "",
    avgPriceVanzare: "",
    avgArea: "",
    avgPricem2History: []
  });
  const [houses, setHouses] = useState<{
    total: number;
    avgSalePrice: number;
    avgSalePricePerM2: number;
    avgMonthlyRent: number;
    perZone: { zone: string; avgSalePricePerM2: number; count: number }[];
  } | null>(null);
  const [bySector, setBySector] = useState<
    { zone: string; avgchirie: number; avgvanzare: number; }[]
  >([]);
  useEffect(() => {
    async function getData() {
      const res = await fetch(`${API_URL}/stats`);
      const data = await res.json();
      setOverView(data);
      setBySector(data.avgPricesPerSector ?? []);
      setHouses(data.houses ?? null);
    }
    getData();
  }, []);
  const maxChirie = Math.max(...bySector.map((s) => s.avgchirie));
  const maxVanzare = Math.max(...bySector.map((s) => s.avgvanzare));
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
      <div className="mb-10">
        <p className="font-mono text-xs uppercase tracking-widest text-accent">
          date live
        </p>
        <h1 className="mt-2 font-display text-3xl tracking-wide sm:text-4xl md:text-5xl">
          STATISTICI
        </h1>
        <p className="mt-3 max-w-md font-body text-sm text-text/70">
          Piața imobiliară din Chișinău, chirii și vânzări, urmărite zilnic.
        </p>
      </div>

      {/* GRID GENERAL — 6 ferestre */}
      <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2 md:grid-cols-3">
        <StatWindow
          label="Anunțuri active"
          value={overView.totalListings}
          lit
        />
        <StatWindow label="Anunțuri chirie" value={overView.totalChirie} />
        <StatWindow label="Anunțuri vânzare" value={overView.totalVanzare} />
        <StatWindow
          label="Preț mediu chirie"
          value={`${overView.avgPriceChirie} €`}
          lit
          accent="alt"
        />
        <StatWindow
          label="Preț mediu vânzare"
          value={`${overView.avgPriceVanzare} €`}
          lit
          accent="alt"
        />
        <StatWindow label="Suprafață medie" value={`${overView.avgArea} m²`} />
      </div>

      {/* CASE — municipiul Chișinău */}
      {houses && houses.total > 0 && (
        <div className="mt-16">
          <h2 className="mb-8 font-display text-2xl tracking-wide">CASE</h2>
          <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2 md:grid-cols-4">
            <StatWindow label="Case urmărite" value={houses.total.toLocaleString("ro-RO")} lit />
            <StatWindow label="Preț mediu vânzare" value={`${houses.avgSalePrice.toLocaleString("ro-RO")} €`} />
            <StatWindow label="Preț mediu / m²" value={`${houses.avgSalePricePerM2} €`} />
            <StatWindow label="Chirie lunară medie" value={`${houses.avgMonthlyRent} €`} />
          </div>
          {houses.perZone.length > 0 && (
            <div className="mt-px grid grid-cols-1 gap-px border border-t-0 border-line bg-line sm:grid-cols-2 md:grid-cols-3">
              {houses.perZone.map((z) => (
                <div key={z.zone} className="flex items-baseline justify-between bg-bg px-6 py-4">
                  <span className="font-body text-sm">{z.zone}</span>
                  <span className="font-mono text-sm text-accent">
                    {z.avgSalePricePerM2} €/m²
                    <span className="ml-2 text-text/40">({z.count})</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* GRAFIC EVOLUȚIE */}
      <div className="mt-16">
        <h2 className="mb-8 font-display text-2xl tracking-wide">
          EVOLUȚIA PREȚULUI MEDIU M2
        </h2>
        <PriceChartSection data={overView.avgPricem2History.toReversed()} />
      </div>

      {/* PE SECTOARE — chirie + vânzare una lângă alta */}
      <div className="mt-16">
        <h2 className="mb-8 font-display text-2xl tracking-wide">
          PREȚ MEDIU PE SECTOR
        </h2>
        <div className="border border-line">
          <div className="grid grid-cols-[1fr_auto] gap-3 border-b border-line px-4 py-3 font-mono text-[10px] uppercase tracking-widest text-text/50 sm:gap-4 sm:px-6 sm:text-[11px]">
            <span>Sector</span>
            <span>Chirie · Vânzare</span>
          </div>
          {bySector
            .sort((a, b) => b.avgvanzare - a.avgvanzare)
            .map((s, i) => (
              <div
                key={s.zone}
                className={`grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-4 sm:gap-4 sm:px-6 ${
                  i !== 0 ? "border-t border-line" : ""
                }`}
              >
                <div>
                  <span className="font-body text-sm">{s.zone}</span>
                  <div className="mt-2 flex flex-col gap-1">
                    <div className="h-2 bg-bg">
                      <div
                        className="h-full bg-accent-alt"
                        style={{
                          width: `${(s.avgchirie / maxChirie) * 100}%`,
                        }}
                      />
                    </div>
                    <div className="h-2 bg-bg">
                      <div
                        className="h-full bg-accent"
                        style={{
                          width: `${(s.avgvanzare / maxVanzare) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono text-sm">
                  <p className="text-accent-alt">{s.avgchirie} €</p>
                  <p className="text-accent">{s.avgvanzare} €</p>
                </div>
              </div>
            ))}
        </div>
      </div>
    </main>
  );
}

function StatWindow({
  label,
  value,
  lit = false,
  accent = "primary",
}: {
  label: string;
  value: string;
  lit?: boolean;
  accent?: "primary" | "alt";
}) {
  return (
    <div
      className={`flex flex-col justify-between p-6 ${
        lit ? "bg-panel" : "bg-bg"
      }`}
    >
      <span className="font-mono text-[11px] uppercase tracking-widest text-text/50">
        {label}
      </span>
      <span
        className={`mt-6 font-mono text-2xl md:text-3xl ${
          lit
            ? accent === "alt"
              ? "text-accent-alt"
              : "text-accent"
            : "text-text/40"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
