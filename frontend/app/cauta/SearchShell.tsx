"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { Facets } from "../lib/api";
import { num } from "../lib/format";
import {
  APT_URL_KINDS, FOND_LABEL, HOUSE_URL_KINDS, KIND_LABEL, OFFER_LABEL, SORT_LABEL,
} from "../lib/labels";
import { applyPatch, type Patch } from "../lib/searchState";
type Ctx = {
  params: Record<string, string>;
  set: (patch: Patch, opts?: { replace?: boolean }) => void;
  pending: boolean;
};

const SearchCtx = createContext<Ctx | null>(null);
const useSearch = () => useContext(SearchCtx)!;

/** Keys that are not filters (don't count, don't reset the page). */
const NOT_FILTERS = new Set(["sort", "pagina", "vedere"]);

export default function SearchShell({ facets, total, children }: {
  facets: Facets; total: number; children: React.ReactNode;
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [sheet, setSheet] = useState(false);

  // The query the user is heading to. Clicks made while a navigation is still
  // loading build on it (not on the last committed URL), and the controls show
  // it right away.
  const committed = sp.toString();
  const latest = useRef(committed);
  const ours = useRef(new Set<string>());
  const [view, setView] = useState(committed);
  useEffect(() => {
    if (ours.current.has(committed)) {
      // One of our own navigations landed; keep showing the newest one.
      if (committed === latest.current) ours.current.clear();
      return;
    }
    // Back button, a link, a chip on another page: follow the URL.
    latest.current = committed;
    ours.current.clear();
    setView(committed);
  }, [committed]);
  const params = useMemo(() => Object.fromEntries(new URLSearchParams(view).entries()), [view]);

  const set = (patch: Patch, opts: { replace?: boolean } = {}) => {
    const qs = applyPatch(latest.current, patch);
    latest.current = qs;
    ours.current.add(qs);
    setView(qs);
    const url = qs ? `${path}?${qs}` : path;
    start(() => (opts.replace ? router.replace(url, { scroll: false }) : router.push(url, { scroll: false })));
  };

  const filterCount = Object.keys(params).filter((k) => !NOT_FILTERS.has(k)).length;

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [sheet]);

  return (
    <SearchCtx.Provider value={{ params, set, pending }}>
      <div className="grid gap-x-10 lg:grid-cols-[17rem_1fr]">
        <aside aria-label="Filtre" className="hidden lg:block">
          <div className="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto pr-2 [scrollbar-width:thin]">
            <Filters facets={facets} />
          </div>
        </aside>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
            <p className="text-sm text-ink-2" aria-live="polite">
              {pending ? "Se încarcă…" : <><span className="font-semibold text-ink">{num(total)}</span> {total === 1 ? "anunț" : "anunțuri"}</>}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-ghost lg:hidden" aria-expanded={sheet} onClick={() => setSheet(true)}>
                Filtre{filterCount > 0 && ` (${filterCount})`}
              </button>
              <SortSelect />
              <ViewToggle />
            </div>
          </div>
          <ActiveChips facets={facets} />
          <div className={`transition-opacity duration-150 ${pending ? "opacity-50" : ""}`} aria-busy={pending}>
            {children}
          </div>
        </div>
      </div>

      {sheet && (
        <div role="dialog" aria-modal="true" aria-label="Filtre" className="fixed inset-0 z-50 flex flex-col bg-paper lg:hidden">
          <div className="flex items-center justify-between border-b border-rule px-4 py-3">
            <p className="font-serif text-xl">Filtre</p>
            <button type="button" className="btn btn-ghost" onClick={() => setSheet(false)}>Închide</button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <Filters facets={facets} />
          </div>
          <div className="border-t border-rule bg-paper px-4 py-3">
            <button type="button" className="btn btn-solid w-full" onClick={() => setSheet(false)}>
              {pending ? "Se încarcă…" : `Arată ${num(total)} ${total === 1 ? "anunț" : "anunțuri"}`}
            </button>
          </div>
        </div>
      )}
    </SearchCtx.Provider>
  );
}

/* ---------- controls ---------- */

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-rule py-4 first:border-t-0 first:pt-0">
      <legend className="float-left mb-2 w-full text-sm font-semibold">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

function Segmented({ name, options, allLabel = "Toate", current }: {
  name: string; options: Record<string, string>; allLabel?: string | null; current?: string;
}) {
  const { params, set } = useSearch();
  const value = current ?? params[name] ?? "";
  const entries: [string, string][] = [...(allLabel ? [["", allLabel] as [string, string]] : []), ...Object.entries(options)];
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([v, label]) => (
        <button key={v || "all"} type="button" aria-pressed={value === v}
          onClick={() => set({ [name]: v || null })}
          className={`rounded-sm border px-2.5 py-1.5 text-sm transition-colors ${
            value === v ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink-3"
          }`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Check({ name, label, value = "1" }: { name: string; label: string; value?: string }) {
  const { params, set } = useSearch();
  const on = params[name] === value;
  return (
    <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={on} onChange={() => set({ [name]: on ? null : value })} className="size-4" />
      {label}
    </label>
  );
}

/** Number input that writes the URL 400 ms after typing stops. */
function NumberField({ name, placeholder, label }: { name: string; placeholder: string; label: string }) {
  const { params, set } = useSearch();
  const urlValue = params[name] ?? "";
  const [value, setValue] = useState(urlValue);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useRef<(() => void) | null>(null);
  const [prevUrl, setPrevUrl] = useState(urlValue);
  if (urlValue !== prevUrl) {
    // URL changed from elsewhere (chip removed, back button): follow it,
    // unless the user is still typing here.
    setPrevUrl(urlValue);
    if (!flush.current) setValue(urlValue);
  }
  // Closing the mobile sheet unmounts the field: apply what was typed, don't drop it.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    flush.current?.();
  }, []);
  return (
    <input
      type="text" inputMode="numeric" aria-label={label} placeholder={placeholder}
      className="field w-full min-w-0 money" value={value}
      onChange={(e) => {
        const v = e.target.value.replace(/[^\d]/g, "");
        setValue(v);
        if (timer.current) clearTimeout(timer.current);
        flush.current = () => {
          flush.current = null;
          timer.current = null;
          set({ [name]: v || null }, { replace: true });
        };
        timer.current = setTimeout(() => flush.current?.(), 400);
      }}
    />
  );
}

function Range({ min, max, unit, label }: { min: string; max: string; unit: string; label: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <NumberField name={min} placeholder={`de la ${unit}`} label={`${label} minim`} />
      <NumberField name={max} placeholder={`până la ${unit}`} label={`${label} maxim`} />
    </div>
  );
}

function Rooms() {
  const { params, set } = useSearch();
  const chosen = (params.camere ?? "").split(",").filter(Boolean);
  const toggle = (r: string) => {
    const next = chosen.includes(r) ? chosen.filter((x) => x !== r) : [...chosen, r].sort();
    set({ camere: next.join(",") || null });
  };
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {["1", "2", "3", "4"].map((r) => (
        <button key={r} type="button" aria-pressed={chosen.includes(r)} onClick={() => toggle(r)}
          className={`rounded-sm border py-1.5 text-sm transition-colors ${
            chosen.includes(r) ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink-3"
          }`}>
          {r === "4" ? "4+" : r}
        </button>
      ))}
    </div>
  );
}

const ZONE_GROUPS: [string, string][] = [["sector", "Sectoare"], ["suburb", "Suburbii"], ["other", "Localități"]];

function Zones({ facets }: { facets: Facets }) {
  const { params, set } = useSearch();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const chosen = (params.zona ?? "").split(",").filter(Boolean);
  const toggle = (slug: string) => {
    const next = chosen.includes(slug) ? chosen.filter((x) => x !== slug) : [...chosen, slug];
    set({ zona: next.join(",") || null });
  };
  const zones = facets.zones.filter((z) => z.slug);
  const needle = q.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const match = (name: string) => !needle || name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(needle);
  const LIMIT = 12;
  let shown = 0;

  if (zones.length === 0) return <p className="text-sm text-ink-3">Nicio zonă pentru filtrele alese.</p>;
  return (
    <div>
      {zones.length > 8 && (
        <input type="search" placeholder="Caută zona" aria-label="Caută zona" value={q}
          onChange={(e) => setQ(e.target.value)} className="field mb-2 w-full" />
      )}
      {ZONE_GROUPS.map(([g, title]) => {
        const list = zones.filter((z) => z.group === g && (match(z.name) || chosen.includes(z.slug)));
        if (!list.length) return null;
        const visible = all || needle ? list : list.filter((z) => chosen.includes(z.slug) || shown++ < LIMIT);
        if (!visible.length) return null;
        return (
          <div key={g} className="mb-2">
            <p className="mb-1 text-xs text-ink-3">{title}</p>
            {visible.map((z) => (
              <label key={z.slug} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={chosen.includes(z.slug)} onChange={() => toggle(z.slug)} />
                <span className="flex-1">{z.name}</span>
                <span className="money text-xs text-ink-3">{num(z.count)}</span>
              </label>
            ))}
          </div>
        );
      })}
      {!needle && zones.length > LIMIT && (
        <button type="button" className="text-sm underline" onClick={() => setAll(!all)}>
          {all ? "Mai puține zone" : `Toate cele ${zones.length} zone`}
        </button>
      )}
    </div>
  );
}

function CitySelect({ facets }: { facets: Facets }) {
  const { params, set } = useSearch();
  const value = params.oras ?? "chisinau";
  return (
    <select className="field w-full" aria-label="Oraș" value={value}
      onChange={(e) => set({ oras: e.target.value === "chisinau" ? null : e.target.value, zona: null })}>
      <option value="chisinau">Chișinău (municipiu)</option>
      <option value="toata-moldova">Toată Moldova</option>
      {facets.cities.filter((c) => c.slug && c.slug !== "chisinau").map((c) => (
        <option key={c.slug} value={c.slug}>{c.name} ({num(c.count)})</option>
      ))}
    </select>
  );
}

function Filters({ facets }: { facets: Facets }) {
  const { params } = useSearch();
  const kind = params.proprietate ?? "";
  const houses = HOUSE_URL_KINDS.includes(kind);
  const apartments = APT_URL_KINDS.includes(kind);
  const rent = params.tip === "chirie" || params.tip === "zi";

  return (
    <div>
      <Group title="Ce cauți">
        <Segmented name="tip" options={{ vanzare: "Cumpăr", chirie: "Chirie", zi: "Pe zi" }} />
      </Group>
      <Group title="Tip de proprietate">
        <Segmented name="proprietate" current={houses ? "case" : kind}
          options={{ apartament: "Apartament", camera: "Cameră", case: "Casă" }} />
        {houses && (
          <div className="mt-2">
            <Segmented name="proprietate" allLabel={null}
              options={{ case: "Toate casele", casa: "Casă", duplex: "Duplex", townhouse: "Townhouse" }} />
          </div>
        )}
      </Group>
      <Group title="Oraș">
        <CitySelect facets={facets} />
      </Group>
      {!houses && kind !== "camera" && (
        <Group title="Camere">
          <Rooms />
        </Group>
      )}
      <Group title={rent ? "Chirie (€)" : "Preț (€)"}>
        <Range min="pret_min" max="pret_max" unit="€" label="Preț" />
      </Group>
      <Group title="Zona">
        <Zones facets={facets} />
      </Group>
      <Group title="Suprafață (m²)">
        <Range min="mp_min" max="mp_max" unit="m²" label="Suprafață" />
        {!rent && (
          <div className="mt-2">
            <NumberField name="pret_mp_max" placeholder="€/m² maxim" label="Preț pe m² maxim" />
          </div>
        )}
      </Group>
      {!houses && (
        <Group title="Etaj">
          <Range min="etaj_min" max="etaj_max" unit="etaj" label="Etaj" />
          <div className="mt-2">
            <Check name="nu_primul" label="Nu la primul etaj" />
            <Check name="nu_ultimul" label="Nu la ultimul etaj" />
          </div>
        </Group>
      )}
      {!houses && (
        <Group title="Fond locativ">
          <Segmented name="fond" options={FOND_LABEL} />
        </Group>
      )}
      {!apartments && (
        <Group title="Casă: teren și niveluri">
          <Range min="teren_min" max="teren_max" unit="ari" label="Teren" />
          <div className="mt-2">
            <Segmented name="nivele" allLabel="Oricâte" options={{ "1": "1 nivel", "2": "2 nivele", "3": "3 nivele" }} />
          </div>
        </Group>
      )}
      <Group title="Doar anunțurile">
        <Check name="scazute" label="Cu prețul scăzut" />
        <Check name="sub_medie" label="Sub media zonei" />
        <Check name="poze" label="Cu poze" />
        <Check name="harta" label="Cu locație pe hartă" />
        <Check name="inactive" label="Inclusiv cele retrase" />
      </Group>
      <Group title="Adăugate">
        <Segmented name="zile" allLabel="Oricând" options={{ "1": "Azi", "7": "7 zile", "30": "30 zile" }} />
      </Group>
    </div>
  );
}

function SortSelect() {
  const { params, set } = useSearch();
  const houses = HOUSE_URL_KINDS.includes(params.proprietate ?? "");
  return (
    <select className="field max-w-[11rem]" aria-label="Ordonează" value={params.sort ?? "noi"}
      onChange={(e) => set({ sort: e.target.value === "noi" ? null : e.target.value })}>
      {Object.entries(SORT_LABEL).filter(([k]) => k !== "teren" || houses).map(([k, v]) => (
        <option key={k} value={k}>{v}</option>
      ))}
    </select>
  );
}

const VIEWS: [string, string][] = [["lista", "Listă"], ["grila", "Grilă"], ["harta", "Hartă"]];

function ViewToggle() {
  const { params, set } = useSearch();
  const value = params.vedere ?? "lista";
  return (
    <div role="group" aria-label="Mod de afișare" className="flex">
      {VIEWS.map(([v, label], i) => (
        <button key={v} type="button" aria-pressed={value === v}
          onClick={() => set({ vedere: v === "lista" ? null : v, pagina: params.pagina ?? null })}
          className={`border px-2.5 py-1.5 text-sm ${i === 0 ? "rounded-l-sm" : ""} ${i === VIEWS.length - 1 ? "rounded-r-sm" : ""} ${
            i > 0 ? "-ml-px" : ""} ${value === v ? "relative border-ink bg-ink text-paper" : "border-rule hover:border-ink-3"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/* ---------- chips ---------- */

function ActiveChips({ facets }: { facets: Facets }) {
  const { params, set } = useSearch();
  const zoneName = new Map(facets.zones.map((z) => [z.slug, z.name]));
  const cityName = new Map(facets.cities.map((c) => [c.slug, c.name]));
  const chips: { key: string; label: string; patch: Patch }[] = [];
  const add = (key: string, label: string, patch: Patch = { [key]: null }) => chips.push({ key, label, patch });
  const p = params;

  if (p.tip && OFFER_LABEL[p.tip]) add("tip", OFFER_LABEL[p.tip]!);
  if (p.proprietate && KIND_LABEL[p.proprietate]) add("proprietate", KIND_LABEL[p.proprietate]!);
  if (p.oras) add("oras", p.oras === "toata-moldova" ? "Toată Moldova" : cityName.get(p.oras) ?? p.oras, { oras: null, zona: null });
  if (p.camere) add("camere", `${p.camere.split(",").map((r) => (r === "4" ? "4+" : r)).join(", ")} ${p.camere === "1" ? "cameră" : "camere"}`);
  for (const z of (p.zona ?? "").split(",").filter(Boolean)) {
    const rest = p.zona!.split(",").filter((x) => x !== z).join(",");
    add(`zona-${z}`, zoneName.get(z) ?? z, { zona: rest || null });
  }
  if (p.pret_min) add("pret_min", `de la ${num(+p.pret_min)} €`);
  if (p.pret_max) add("pret_max", `până la ${num(+p.pret_max)} €`);
  if (p.mp_min) add("mp_min", `de la ${num(+p.mp_min)} m²`);
  if (p.mp_max) add("mp_max", `până la ${num(+p.mp_max)} m²`);
  if (p.pret_mp_max) add("pret_mp_max", `max ${num(+p.pret_mp_max)} €/m²`);
  if (p.etaj_min) add("etaj_min", `etaj de la ${p.etaj_min}`);
  if (p.etaj_max) add("etaj_max", `etaj până la ${p.etaj_max}`);
  if (p.nu_primul) add("nu_primul", "nu primul etaj");
  if (p.nu_ultimul) add("nu_ultimul", "nu ultimul etaj");
  if (p.fond && FOND_LABEL[p.fond]) add("fond", FOND_LABEL[p.fond]!);
  if (p.teren_min) add("teren_min", `teren de la ${p.teren_min} ari`);
  if (p.teren_max) add("teren_max", `teren până la ${p.teren_max} ari`);
  if (p.nivele) add("nivele", `${p.nivele} ${p.nivele === "1" ? "nivel" : "nivele"}`);
  if (p.scazute) add("scazute", "cu prețul scăzut");
  if (p.sub_medie) add("sub_medie", "sub media zonei");
  if (p.poze) add("poze", "cu poze");
  if (p.harta) add("harta", "cu locație");
  if (p.inactive) add("inactive", "inclusiv retrase");
  if (p.zile) add("zile", p.zile === "1" ? "adăugate azi" : `ultimele ${p.zile} zile`);

  if (!chips.length) return null;
  const reset: Patch = Object.fromEntries(Object.keys(p).filter((k) => !NOT_FILTERS.has(k)).map((k) => [k, null]));
  return (
    <div className="flex flex-wrap items-center gap-1.5 py-3">
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={() => set(c.patch)} aria-label={`Elimină filtrul ${c.label}`}
          className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-sheet px-2 py-1 text-sm hover:border-ink">
          {c.label}
          <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true"><path d="M1 1l7 7M8 1L1 8" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
      ))}
      <button type="button" onClick={() => set(reset)} className="px-2 py-1 text-sm underline">Resetează</button>
    </div>
  );
}
