"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Home page search: builds a clean /cauta URL from four choices. */
export default function QuickSearch({ zones }: { zones: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [tip, setTip] = useState("chirie");
  const [kind, setKind] = useState("apartament");
  const [zone, setZone] = useState("");
  const [max, setMax] = useState("");

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const q = new URLSearchParams({ tip, proprietate: kind });
    if (zone) q.set("zona", zone);
    if (max) q.set("pret_max", max);
    router.push(`/cauta?${q}`);
  };
  const seg = (on: boolean) =>
    `rounded-sm border px-3 py-2 text-sm transition-colors ${on ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink-3"}`;

  return (
    <form onSubmit={go} className="grid gap-3 border-y-2 border-rule-strong py-4 md:grid-cols-[auto_auto_1fr_10rem_auto] md:items-end">
      <fieldset>
        <legend className="mb-1 text-xs text-ink-2">Vreau să</legend>
        <div className="flex gap-1.5">
          <button type="button" aria-pressed={tip === "chirie"} className={seg(tip === "chirie")} onClick={() => setTip("chirie")}>închiriez</button>
          <button type="button" aria-pressed={tip === "vanzare"} className={seg(tip === "vanzare")} onClick={() => setTip("vanzare")}>cumpăr</button>
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs text-ink-2">Un</legend>
        <div className="flex gap-1.5">
          <button type="button" aria-pressed={kind === "apartament"} className={seg(kind === "apartament")} onClick={() => setKind("apartament")}>apartament</button>
          <button type="button" aria-pressed={kind === "case"} className={seg(kind === "case")} onClick={() => setKind("case")}>casă</button>
        </div>
      </fieldset>
      <label className="text-xs text-ink-2">
        În zona
        <select className="field mt-1 w-full text-sm text-ink" value={zone} onChange={(e) => setZone(e.target.value)}>
          <option value="">oricare din Chișinău</option>
          {zones.map((z) => <option key={z.slug} value={z.slug}>{z.name}</option>)}
        </select>
      </label>
      <label className="text-xs text-ink-2">
        Până la (€)
        <input className="field money mt-1 w-full text-sm text-ink" inputMode="numeric" placeholder={tip === "chirie" ? "ex. 500" : "ex. 80000"}
          value={max} onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ""))} />
      </label>
      <button type="submit" className="btn btn-solid">Caută</button>
    </form>
  );
}
