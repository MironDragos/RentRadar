"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { Facets } from "../lib/api";
import { num } from "../lib/format";
import { APT_URL_KINDS, HOUSE_URL_KINDS } from "../lib/labels";
import { fmt, plural } from "../lib/i18n";
import { usePagePath, useT } from "../lib/i18n/client";
import { zoneName as zoneRu } from "../lib/text";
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
/** Set in the quick bar, not in the filter panel. */
const QUICK = new Set(["tip", "proprietate", "camere", "sub_pret"]);

export default function SearchShell({ facets, total, children }: {
  facets: Facets; total: number; children: React.ReactNode;
}) {
  const router = useRouter();
  const { lang, t, href } = useT();
  const path = href(usePagePath());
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

  const filterCount = Object.keys(params).filter((k) => !NOT_FILTERS.has(k) && !QUICK.has(k)).length;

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
      <QuickBar onFilters={() => setSheet(true)} filterCount={filterCount} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2" aria-live="polite">
          {pending ? t.common.loading : <><b className="price money text-[19px] text-ink">{num(total)}</b> {plural(lang, total, t.common.ads)}</>}
        </p>
        <div className="flex items-center gap-2">
          <SortSelect />
          <ViewToggle />
        </div>
      </div>
      <ActiveChips facets={facets} />
      <div className={`transition-opacity duration-150 ${pending ? "opacity-50" : ""}`} aria-busy={pending}>
        {children}
      </div>

      {sheet && (
        <div className="fixed inset-0 z-[1100] bg-black/30" onClick={() => setSheet(false)} aria-hidden="true" />
      )}
      {sheet && (
        <div role="dialog" aria-modal="true" aria-label={t.search.filters} className="fixed inset-y-0 right-0 z-[1101] flex w-full flex-col bg-sheet sm:w-[26rem] sm:border-l sm:border-rule">
          <div className="flex items-center justify-between border-b border-rule px-4 py-3">
            <p className="font-serif text-lg font-bold">{t.search.filters}</p>
            <button type="button" className="btn btn-ghost" onClick={() => setSheet(false)}>{t.search.close}</button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <Filters facets={facets} />
          </div>
          <div className="border-t border-rule bg-sheet px-4 py-3">
            <button type="button" className="btn btn-solid h-12 w-full text-base" onClick={() => setSheet(false)}>
              {pending ? t.common.loading : fmt(t.search.show, { n: num(total), ads: plural(lang, total, t.common.ads) })}
            </button>
          </div>
        </div>
      )}
    </SearchCtx.Provider>
  );
}

/* ---------- quick bar: the three choices almost everyone makes ---------- */

type Service = "rent" | "sale" | "houses" | "daily";
const SERVICE_PATCH: Record<Service, Patch> = {
  rent: { tip: "chirie", proprietate: null },
  sale: { tip: "vanzare", proprietate: "apartament" },
  houses: { tip: "vanzare", proprietate: "case", camere: null },
  daily: { tip: "zi", proprietate: null },
};

export function serviceOf(params: Record<string, string>): Service | null {
  const houses = HOUSE_URL_KINDS.includes(params.proprietate ?? "");
  if (params.tip === "chirie") return "rent";
  if (params.tip === "zi") return "daily";
  if (params.tip === "vanzare") return houses ? "houses" : "sale";
  return null;
}

function QuickBar({ onFilters, filterCount }: { onFilters: () => void; filterCount: number }) {
  const { params, set } = useSearch();
  const { t } = useT();
  const service = serviceOf(params);
  const houses = HOUSE_URL_KINDS.includes(params.proprietate ?? "");
  const chosen = (params.camere ?? "").split(",").filter(Boolean);
  const toggleRoom = (r: string) => {
    const next = chosen.includes(r) ? chosen.filter((x) => x !== r) : [...chosen, r].sort();
    set({ camere: next.join(",") || null });
  };
  const under = params.sub_pret === "1";
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-5">
      <div role="group" aria-label={t.search.sort} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {(["rent", "sale", "houses", "daily"] as Service[]).map((k) => (
          <button key={k} type="button" className="chip" aria-pressed={service === k} onClick={() => set(SERVICE_PATCH[k])}>
            {t.services[`${k}Tab` as "rentTab"]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {!houses && params.proprietate !== "camera" && (
          <div role="group" aria-label={t.search.rooms} className="flex items-center gap-1">
            <span className="mr-1 text-[15px] text-ink-2">{t.search.rooms}</span>
            {["1", "2", "3", "4"].map((r) => (
              <button key={r} type="button" className="chip chip-soft chip-sm min-w-10 px-0" aria-pressed={chosen.includes(r)} onClick={() => toggleRoom(r)}>
                {r === "4" ? "4+" : r}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="chip chip-soft chip-sm" aria-pressed={under} onClick={() => set({ sub_pret: under ? null : "1" })}>
          {t.search.under}
        </button>
        <button type="button" className="chip chip-sm" onClick={onFilters} aria-haspopup="dialog">
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" />
          </svg>
          {t.search.filters}{filterCount > 0 && ` (${filterCount})`}
        </button>
      </div>
    </div>
  );
}

/* ---------- controls ---------- */

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-rule py-4 first:border-t-0 first:pt-0">
      <legend className="float-left mb-2 w-full font-bold">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

function Segmented({ name, options, allLabel, current }: {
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
          className="chip chip-soft chip-sm">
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
  const { t } = useT();
  return (
    <div className="grid grid-cols-2 gap-2">
      <NumberField name={min} placeholder={fmt(t.search.from, { u: unit })} label={fmt(t.search.min, { x: label })} />
      <NumberField name={max} placeholder={fmt(t.search.to, { u: unit })} label={fmt(t.search.max, { x: label })} />
    </div>
  );
}

const ZONE_GROUPS = ["sector", "suburb", "other"] as const;

function Zones({ facets }: { facets: Facets }) {
  const { params, set } = useSearch();
  const { lang, t } = useT();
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

  if (zones.length === 0) return <p className="text-sm text-ink-3">{t.search.noZones}</p>;
  return (
    <div>
      {zones.length > 8 && (
        <input type="search" placeholder={t.search.searchZone} aria-label={t.search.searchZone} value={q}
          onChange={(e) => setQ(e.target.value)} className="field mb-2 w-full" />
      )}
      {ZONE_GROUPS.map((g) => {
        const title = t.search.zoneGroups[g];
        const list = zones.filter((z) => z.group === g && (match(z.name) || match(zoneRu(lang, z.name)) || chosen.includes(z.slug)));
        if (!list.length) return null;
        const visible = all || needle ? list : list.filter((z) => chosen.includes(z.slug) || shown++ < LIMIT);
        if (!visible.length) return null;
        return (
          <div key={g} className="mb-2">
            <p className="mb-1 text-xs text-ink-3">{title}</p>
            {visible.map((z) => (
              <label key={z.slug} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={chosen.includes(z.slug)} onChange={() => toggle(z.slug)} />
                <span className="flex-1">{zoneRu(lang, z.name)}</span>
                <span className="money text-xs text-ink-3">{num(z.count)}</span>
              </label>
            ))}
          </div>
        );
      })}
      {!needle && zones.length > LIMIT && (
        <button type="button" className="text-sm underline" onClick={() => setAll(!all)}>
          {all ? t.search.fewerZones : fmt(t.search.moreZones, { n: zones.length })}
        </button>
      )}
    </div>
  );
}

function CitySelect({ facets }: { facets: Facets }) {
  const { params, set } = useSearch();
  const { t } = useT();
  const value = params.oras ?? "chisinau";
  return (
    <select className="field w-full" aria-label={t.search.g.city} value={value}
      onChange={(e) => set({ oras: e.target.value === "chisinau" ? null : e.target.value, zona: null })}>
      <option value="chisinau">{t.search.chisinau}</option>
      <option value="toata-moldova">{t.search.allMoldova}</option>
      {facets.cities.filter((c) => c.slug && c.slug !== "chisinau").map((c) => (
        <option key={c.slug} value={c.slug}>{c.name} ({num(c.count)})</option>
      ))}
    </select>
  );
}

function Filters({ facets }: { facets: Facets }) {
  const { params } = useSearch();
  const { t } = useT();
  const g = t.search.g;
  const kind = params.proprietate ?? "";
  const houses = HOUSE_URL_KINDS.includes(kind);
  const apartments = APT_URL_KINDS.includes(kind);
  const rent = params.tip === "chirie" || params.tip === "zi";

  return (
    <div>
      {houses ? (
        <Group title={g.houseType}>
          <Segmented name="proprietate" allLabel={null} options={t.search.houseKinds} />
        </Group>
      ) : (
        <Group title={t.listing.f.type}>
          <Segmented name="proprietate" allLabel={t.search.kind.any}
            options={{ apartament: t.search.kind.apartment, camera: t.search.kind.room }} />
        </Group>
      )}
      <Group title={g.city}>
        <CitySelect facets={facets} />
      </Group>
      <Group title={rent ? g.rentPrice : g.price}>
        <Range min="pret_min" max="pret_max" unit="€" label={rent ? g.rentPrice : g.price} />
      </Group>
      <Group title={g.zone}>
        <Zones facets={facets} />
      </Group>
      <Group title={g.area}>
        <Range min="mp_min" max="mp_max" unit="m²" label={g.area} />
        {!rent && (
          <div className="mt-2">
            <NumberField name="pret_mp_max" placeholder={g.ppmMax} label={g.ppmMax} />
          </div>
        )}
      </Group>
      {!houses && (
        <Group title={g.floor}>
          <Range min="etaj_min" max="etaj_max" unit="" label={g.floor} />
          <div className="mt-2">
            <Check name="nu_primul" label={t.search.notFirst} />
            <Check name="nu_ultimul" label={t.search.notLast} />
          </div>
        </Group>
      )}
      {!houses && (
        <Group title={g.building}>
          <Segmented name="fond" allLabel={t.search.offer.all} options={t.search.fond} />
        </Group>
      )}
      {!apartments && (
        <Group title={g.houseExtra}>
          <Range min="teren_min" max="teren_max" unit="ari" label={g.houseExtra} />
          <div className="mt-2">
            <Segmented name="nivele" allLabel={t.common.any} options={t.search.levels} />
          </div>
        </Group>
      )}
      <Group title={g.only}>
        <Check name="sub_pret" label={t.search.under} />
        <Check name="scazute" label={t.search.dropped} />
        <Check name="poze" label={t.search.photos} />
        <Check name="harta" label={t.search.withMap} />
        <Check name="inactive" label={t.search.inactive} />
      </Group>
      <Group title={g.added}>
        <Segmented name="zile" allLabel={t.search.anyTime} options={{ "1": t.search.addedToday, "7": t.search.days7, "30": t.search.days30 }} />
      </Group>
    </div>
  );
}

function SortSelect() {
  const { params, set } = useSearch();
  const { t } = useT();
  const houses = HOUSE_URL_KINDS.includes(params.proprietate ?? "");
  const sale = params.tip === "vanzare";
  return (
    <select className="field min-w-0 max-w-[11rem] sm:max-w-[15rem]" aria-label={t.search.sort} value={params.sort ?? "noi"}
      onChange={(e) => set({ sort: e.target.value === "noi" ? null : e.target.value })}>
      {Object.entries(t.search.sorts).filter(([k]) => (k !== "teren" || houses) && (k !== "pret_mp" || sale)).map(([k, v]) => (
        <option key={k} value={k}>{v}</option>
      ))}
    </select>
  );
}

/** List or map; on wide screens both show side by side, so this is for phones. */
function ViewToggle() {
  const { params, set } = useSearch();
  const { t } = useT();
  const map = params.vedere === "harta";
  return (
    <div role="group" aria-label={t.search.mapView} className="inline-flex rounded-full border border-rule bg-sheet p-1 lg:hidden">
      {([[null, t.search.listView], ["harta", t.search.mapView]] as [string | null, string][]).map(([v, label]) => (
        <button key={label} type="button" aria-pressed={(v === "harta") === map}
          onClick={() => set({ vedere: v, pagina: params.pagina ?? null })}
          className={`rounded-full px-4 py-1.5 text-[15px] ${(v === "harta") === map ? "bg-tei-soft font-bold text-tei" : "text-ink-2"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/* ---------- chips ---------- */

function ActiveChips({ facets }: { facets: Facets }) {
  const { params, set } = useSearch();
  const { lang, t } = useT();
  const c = t.search.chip;
  const zoneLabel = new Map(facets.zones.map((z) => [z.slug, zoneRu(lang, z.name)]));
  const cityName = new Map(facets.cities.map((x) => [x.slug, x.name]));
  const chips: { key: string; label: string; patch: Patch }[] = [];
  const add = (key: string, label: string, patch: Patch = { [key]: null }) => chips.push({ key, label, patch });
  const p = params;

  if (p.proprietate === "camera") add("proprietate", t.search.kind.room);
  if (p.proprietate && ["casa", "duplex", "townhouse"].includes(p.proprietate)) add("proprietate", t.search.houseKinds[p.proprietate as "casa"], { proprietate: "case" });
  if (p.oras) add("oras", p.oras === "toata-moldova" ? t.search.allMoldova : cityName.get(p.oras) ?? p.oras, { oras: null, zona: null });
  for (const z of (p.zona ?? "").split(",").filter(Boolean)) {
    const rest = p.zona!.split(",").filter((x) => x !== z).join(",");
    add(`zona-${z}`, zoneLabel.get(z) ?? z, { zona: rest || null });
  }
  if (p.zona_harta) add("zona_harta", c.area);
  if (p.pret_min) add("pret_min", fmt(c.from, { v: `${num(+p.pret_min)} €` }));
  if (p.pret_max) add("pret_max", fmt(c.to, { v: `${num(+p.pret_max)} €` }));
  if (p.mp_min) add("mp_min", fmt(c.from, { v: `${num(+p.mp_min)} m²` }));
  if (p.mp_max) add("mp_max", fmt(c.to, { v: `${num(+p.mp_max)} m²` }));
  if (p.pret_mp_max) add("pret_mp_max", fmt(c.ppm, { v: num(+p.pret_mp_max) }));
  if (p.etaj_min) add("etaj_min", fmt(c.floorFrom, { v: p.etaj_min }));
  if (p.etaj_max) add("etaj_max", fmt(c.floorTo, { v: p.etaj_max }));
  if (p.nu_primul) add("nu_primul", c.notFirst);
  if (p.nu_ultimul) add("nu_ultimul", c.notLast);
  if (p.fond && p.fond in t.search.fond) add("fond", t.search.fond[p.fond as "nou"]);
  if (p.teren_min) add("teren_min", fmt(c.landFrom, { v: p.teren_min }));
  if (p.teren_max) add("teren_max", fmt(c.landTo, { v: p.teren_max }));
  if (p.nivele) add("nivele", fmt(c.levels, { v: p.nivele }));
  if (p.scazute) add("scazute", c.dropped);
  if (p.sub_medie) add("sub_medie", c.under);
  if (p.poze) add("poze", c.photos);
  if (p.harta) add("harta", c.withMap);
  if (p.inactive) add("inactive", c.inactive);
  if (p.zile) add("zile", p.zile === "1" ? c.today : fmt(c.lastDays, { v: p.zile }));

  if (!chips.length) return null;
  const reset: Patch = Object.fromEntries(Object.keys(p).filter((k) => !NOT_FILTERS.has(k) && !QUICK.has(k)).map((k) => [k, null]));
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-3">
      {chips.map((x) => (
        <button key={x.key} type="button" onClick={() => set(x.patch)} aria-label={fmt(t.search.remove, { x: x.label })}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-tei bg-tei-soft px-3 text-sm font-bold text-tei hover:bg-sheet">
          {x.label}
          <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true"><path d="M1 1l7 7M8 1L1 8" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
      ))}
      <button type="button" onClick={() => set(reset)} className="min-h-9 px-2 text-sm font-bold text-ink-2 underline hover:text-ink">{t.search.clearAll}</button>
    </div>
  );
}
