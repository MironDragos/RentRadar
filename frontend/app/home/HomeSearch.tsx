"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { HomeResponse, ServiceKey } from "../lib/api";
import { eur, eurM2, num } from "../lib/format";
import { fmt, plural } from "../lib/i18n";
import { useT } from "../lib/i18n/client";
import { thousands, zoneName } from "../lib/text";

const ZoneMap = dynamic(() => import("./ZoneMap"), {
  ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-tei-soft" />,
});

type Do = "rent" | "buy" | "daily";

/** "Vreau să [închiriez pe lună] [un apartament] cu [2 camere] în [tot Chișinăul]", with the sector prices on a map. */
export default function HomeSearch({ data }: { data: HomeResponse }) {
  const { lang, t, href } = useT();
  const router = useRouter();
  const [act, setAct] = useState<Do>("rent");
  const [house, setHouse] = useState(false);
  const [rooms, setRooms] = useState("2");
  const [zone, setZone] = useState("");
  const service: ServiceKey = act === "rent" ? "rent" : act === "daily" ? "daily" : house ? "houses" : "sale";
  const s = data.services.find((x) => x.key === service);
  const roomsTxt = t.home.roomsOpt[rooms as "1"];

  const value = (z: HomeResponse["zones"][number]): string | null => {
    if (service === "rent") return z.rent[rooms] ? eur(z.rent[rooms]) : null;
    if (service === "daily") return z.daily[rooms] ?? z.daily["1"] ? eur(z.daily[rooms] ?? z.daily["1"]) : null;
    if (service === "houses") return z.house ? thousands(t, z.house) : null;
    return z.salePrice[rooms] ? thousands(t, z.salePrice[rooms]) : null;
  };
  const labels = data.zones.map((z) => ({ slug: z.slug, name: zoneName(lang, z.zone), lat: z.lat, lon: z.lon, n: z.n, value: value(z) })).filter((z) => z.value);
  const caption = service === "houses" ? t.home.map.houses
    : fmt(t.home.map[service === "sale" ? "flats" : service], { rooms: roomsTxt });

  const go = () => {
    const q = new URLSearchParams();
    q.set("tip", act === "rent" ? "chirie" : act === "daily" ? "zi" : "vanzare");
    if (act === "buy") q.set("proprietate", house ? "case" : "apartament");
    if (!(act === "buy" && house)) q.set("camere", rooms);
    if (zone) q.set("zona", zone);
    router.push(href(`/cauta?${q.toString()}`));
  };
  const sel = "field appearance-none border-0 border-b-2 border-tei bg-transparent px-1 py-0 font-serif text-[1.15em] font-bold text-tei rounded-none min-h-0 focus-visible:outline-offset-2";
  const goLabel = t.home.go[service === "sale" ? "flats" : service];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.05fr] lg:items-stretch">
      <div className="flex flex-col justify-center">
        <h1 className="max-w-[18ch] text-[30px] sm:text-[44px]">{t.home.title}</h1>
        <p className="mt-2 text-[18px] text-ink-2">{t.home.lead}</p>
        <form className="panel mt-6 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <p className="text-[19px] leading-[2.1] sm:text-[23px]">
            {t.home.want}{" "}
            <select aria-label={t.home.what} className={sel} value={act} onChange={(e) => setAct(e.target.value as Do)}>
              <option value="rent">{t.home.rentMonthly}</option>
              <option value="buy">{t.home.buy}</option>
              <option value="daily">{t.home.rentDaily}</option>
            </select>{" "}
            <select aria-label={t.home.kindLabel} className={sel} value={house && act === "buy" ? "house" : "flat"}
              onChange={(e) => setHouse(e.target.value === "house")}>
              <option value="flat">{t.home.anApartment}</option>
              {act === "buy" && <option value="house">{t.home.aHouse}</option>}
            </select>
            {!(act === "buy" && house) && (<>
              {" "}{t.home.with}{" "}
              <select aria-label={t.home.roomsLabel} className={sel} value={rooms} onChange={(e) => setRooms(e.target.value)}>
                {Object.entries(t.home.roomsOpt).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </>)}{" "}
            {t.home.in}{" "}
            <select aria-label={t.home.zoneLabel} className={sel} value={zone} onChange={(e) => setZone(e.target.value)}>
              <option value="">{t.home.wholeCity}</option>
              {data.zones.map((z) => <option key={z.slug} value={z.slug}>{zoneName(lang, z.zone)}</option>)}
            </select>
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="submit" className="btn btn-solid h-12 px-6 text-[17px]">{goLabel}</button>
            {s && (
              <p className="text-[15px] text-ink-2">
                {fmt(t.home.live, { u: num(s.under), n: num(s.n), what: t.home.liveWhat[service === "sale" ? "flats" : service] })}
              </p>
            )}
          </div>
        </form>
      </div>
      <figure className="panel flex min-h-[340px] flex-col overflow-hidden sm:min-h-[420px]">
        <figcaption className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-4 py-2.5">
          <span className="font-bold">{caption}</span>
          <span className="text-sm text-ink-2">{t.home.mapHint}</span>
        </figcaption>
        <div className="relative flex-1">
          <div className="absolute inset-0"><ZoneMap zones={labels} chosen={zone} onPick={setZone} /></div>
        </div>
        {s?.typicalPpm && service === "sale" ? <p className="sr-only">{eurM2(s.typicalPpm)}</p> : null}
      </figure>
    </div>
  );
}
