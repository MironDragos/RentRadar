"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const OFFERS: [string, string][] = [["chirie", "Chirie"], ["vanzare", "Cumpărare"], ["zi", "Chirie pe zi"]];
const KINDS: [string, string][] = [["apartament", "Apartament"], ["case", "Casă"], ["camera", "Cameră"]];

/** Home page search: four plain choices, then straight to the results. */
export default function QuickSearch({ zones }: { zones: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [tip, setTip] = useState("chirie");
  const [kind, setKind] = useState("apartament");
  const [rooms, setRooms] = useState<string[]>([]);
  const [zone, setZone] = useState("");
  const [max, setMax] = useState("");
  const showRooms = kind === "apartament";

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const q = new URLSearchParams({ tip, proprietate: kind });
    if (showRooms && rooms.length) q.set("camere", [...rooms].sort().join(","));
    if (zone) q.set("zona", zone);
    if (max) q.set("pret_max", max);
    router.push(`/cauta?${q}`);
  };
  const toggleRoom = (r: string) => setRooms((x) => (x.includes(r) ? x.filter((y) => y !== r) : [...x, r]));

  return (
    <form onSubmit={go} className="panel overflow-hidden shadow-[0_6px_24px_rgb(0_0_0/0.06)]">
      <div role="group" aria-label="Ce cauți" className="flex border-b border-rule">
        {OFFERS.map(([v, label]) => (
          <button key={v} type="button" aria-pressed={tip === v} onClick={() => setTip(v)}
            className={`-mb-px flex-1 border-b-[3px] px-3 py-3.5 text-[0.95rem] font-semibold transition-colors sm:flex-none sm:px-6 ${
              tip === v ? "border-brand text-brand" : "border-transparent text-ink-2 hover:text-ink"
            }`}>
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[auto_auto_minmax(10rem,1fr)_9rem_auto] lg:items-end">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-ink-2">Tip</legend>
          <div className="flex flex-wrap gap-1.5">
            {KINDS.map(([v, label]) => (
              <button key={v} type="button" className="chip" aria-pressed={kind === v} onClick={() => setKind(v)}>{label}</button>
            ))}
          </div>
        </fieldset>

        <fieldset disabled={!showRooms} className={showRooms ? "" : "opacity-40"}>
          <legend className="mb-1.5 text-sm font-medium text-ink-2">Camere</legend>
          <div className="flex gap-1.5">
            {["1", "2", "3", "4"].map((r) => (
              <button key={r} type="button" className="chip min-w-11 px-0" aria-pressed={showRooms && rooms.includes(r)}
                onClick={() => toggleRoom(r)}>
                {r === "4" ? "4+" : r}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="block text-sm font-medium text-ink-2">
          Sector / zonă
          <select className="field mt-1.5 w-full font-normal text-ink" value={zone} onChange={(e) => setZone(e.target.value)}>
            <option value="">Tot Chișinăul</option>
            {zones.map((z) => <option key={z.slug} value={z.slug}>{z.name}</option>)}
          </select>
        </label>

        <label className="block text-sm font-medium text-ink-2">
          Preț maxim, €
          <input className="field money mt-1.5 w-full font-normal text-ink" inputMode="numeric"
            placeholder={tip === "vanzare" ? "ex. 70000" : tip === "zi" ? "ex. 40" : "ex. 400"}
            value={max} onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ""))} />
        </label>

        <button type="submit" className="btn btn-solid h-12 px-8 text-base">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" strokeLinecap="round" />
          </svg>
          Caută
        </button>
      </div>
    </form>
  );
}
