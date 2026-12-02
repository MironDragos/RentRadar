"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/** A <select> bound to one URL param; changing it resets the page number. */
export default function ParamSelect({ name, label, options, allLabel }: {
  name: string; label: string; options: [string, string][]; allLabel: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-ink-2">{label}</span>
      <select className={`field ${pending ? "opacity-60" : ""}`} value={sp.get(name) ?? ""}
        onChange={(e) => {
          const next = new URLSearchParams(sp);
          if (e.target.value) next.set(name, e.target.value);
          else next.delete(name);
          next.delete("pagina");
          const qs = next.toString();
          start(() => router.push(qs ? `${path}?${qs}` : path, { scroll: false }));
        }}>
        <option value="">{allLabel}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
