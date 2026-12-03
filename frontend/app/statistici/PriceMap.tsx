"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";

export type Spot = { slug: string; name: string; lat: number; lon: number; n: number; value: number; text: string };

const CENTER: [number, number] = [47.0245, 28.8323];
const LIGHT = [0xc9, 0xdf, 0xcf], DARK = [0x1f, 0x47, 0x32];
const shade = (f: number) => `rgb(${LIGHT.map((c, i) => Math.round(c + (DARK[i]! - c) * f)).join(",")})`;
const km = (a: Spot) => Math.hypot((a.lat - CENTER[0]) * 111, (a.lon - CENTER[1]) * 76);

/** Frames the city: sectors within 9 km of the centre (the far suburbs stay reachable by panning). */
function Frame({ spots: all }: { spots: Spot[] }) {
  const map = useMap();
  useEffect(() => {
    const spots = busiest(map, all);
    const near = spots.filter((s) => km(s) < 9);
    const use = near.length >= 3 ? near : spots;
    if (use.length) map.fitBounds(L.latLngBounds(use.map((s) => [s.lat, s.lon] as [number, number])), { padding: [36, 36], maxZoom: 13 });
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map, all]);
  return null;
}

type Side = "r" | "l" | "t" | "b" | "tr" | "br" | "tl" | "bl";
type Placed = { s: Spot; side: Side; dx: number; dy: number };

/** Puts each label beside its dot, on whichever side is free; busy sectors first, the rest skipped. */
/** Phones get the ten busiest sectors; the rest are in the chart below. */
const busiest = (map: L.Map, all: Spot[]) => (map.getSize().x < 500 ? [...all].sort((a, b) => b.n - a.n).slice(0, 10) : all);
const isCompact = (map: L.Map) => map.getSize().x < 500;

const radius = (s: Spot, maxN: number) => 5 + 8 * Math.sqrt(s.n / maxN);

function useLabels(spots: Spot[], maxN: number): Placed[] {
  const map = useMap();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((x) => x + 1);
    map.on("zoomend moveend resize", on);
    return () => { map.off("zoomend moveend resize", on); };
  }, [map]);
  return useMemo(() => {
    const size = map.getSize();
    const boxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const dots = spots.map((s) => map.latLngToContainerPoint([s.lat, s.lon]));
    // Dots are obstacles too.
    dots.forEach((p, i) => { const r = radius(spots[i]!, maxN) - 2; boxes.push({ x1: p.x - r, y1: p.y - r, x2: p.x + r, y2: p.y + r }); });
    const out: Placed[] = [];
    const order = spots.map((s, i) => ({ s, p: dots[i]! })).sort((a, b) => b.s.n - a.s.n);
    for (const { s, p } of order) {
      const compact = isCompact(map);
      const w = compact ? 12 + Math.max(s.name.length * 6.3, s.text.length * 6.9) : 14 + (s.name.length + s.text.length) * 6.6;
      const h = compact ? 33 : 21;
      const g = radius(s, maxN) + 3;
      const tries: [Side, number, number][] = [
        ["r", p.x + g, p.y - h / 2], ["l", p.x - g - w, p.y - h / 2], ["t", p.x - w / 2, p.y - g - h], ["b", p.x - w / 2, p.y + g],
        ["tr", p.x + g * 0.7, p.y - g * 0.7 - h], ["br", p.x + g * 0.7, p.y + g * 0.7], ["tl", p.x - g * 0.7 - w, p.y - g * 0.7 - h], ["bl", p.x - g * 0.7 - w, p.y + g * 0.7],
      ];
      for (const [side, x, y] of tries) {
        const r = { x1: x, y1: y, x2: x + w, y2: y + h };
        if (r.x1 < 4 || r.y1 < 4 || r.x2 > size.x - 4 || r.y2 > size.y - 4) continue;
        if (boxes.some((b) => r.x1 < b.x2 + 2 && r.x2 > b.x1 - 2 && r.y1 < b.y2 + 2 && r.y2 > b.y1 - 2)) continue;
        boxes.push(r);
        out.push({ s, side, dx: x - p.x, dy: y - p.y });
        break;
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, spots, tick, maxN]);
}

function Layer({ spots: all, chosen, onPick }: { spots: Spot[]; chosen: string; onPick: (slug: string) => void }) {
  const map = useMap();
  const spots = busiest(map, all);
  const compact = isCompact(map);
  const maxN = Math.max(...spots.map((s) => s.n));
  const labels = useLabels(spots, maxN);
  const lo = Math.min(...spots.map((s) => s.value)), hi = Math.max(...spots.map((s) => s.value));
  return (
    <>
      {spots.map((s) => {
        const f = (s.value - lo) / (hi - lo || 1);
        const on = chosen === s.slug;
        return (
          <CircleMarker key={s.slug} center={[s.lat, s.lon]} radius={radius(s, maxN)}
            pathOptions={{ color: on ? "#e6d57c" : "#fff", weight: on ? 4 : 2, fillColor: shade(f), fillOpacity: chosen && !on ? 0.45 : 0.95 }}
            eventHandlers={{ click: () => onPick(on ? "" : s.slug) }}>
            <Tooltip direction="top" offset={[0, -8]}>{`${s.name}: ${s.text}`}</Tooltip>
          </CircleMarker>
        );
      })}
      {labels.map(({ s, side, dx, dy }) => (
        <Marker key={`${s.slug}-${side}`} position={[s.lat, s.lon]} interactive={false} keyboard={false}
          icon={L.divIcon({
            className: "", iconSize: [0, 0],
            html: `<div style="transform:translate(${dx}px,${dy}px);width:max-content;font:13px var(--font-sans);color:var(--ink);background:rgba(255,255,255,.92);border-radius:6px;padding:1px 6px;box-shadow:0 1px 3px rgba(0,0,0,.15);${chosen && chosen !== s.slug ? "opacity:.5" : ""}">${compact ? `<div style="font-size:12px;color:var(--ink-2);line-height:1.2">${s.name}</div><b style="line-height:1.3">${s.text}</b>` : `${s.name} <b>${s.text}</b>`}</div>`,
          })} />
      ))}
    </>
  );
}

export default function PriceMap({ spots, chosen, onPick, lowText, highText }: {
  spots: Spot[]; chosen: string; onPick: (slug: string) => void; lowText: string; highText: string;
}) {
  return (
    <div className="relative h-full w-full">
      <MapContainer center={CENTER} zoom={12} scrollWheelZoom={false} className="h-full w-full">
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Frame spots={spots} />
        <Layer spots={spots} chosen={chosen} onPick={onPick} />
      </MapContainer>
      <div className="pointer-events-none absolute bottom-2 left-2 z-[1000] flex items-center gap-2 rounded-md bg-white/90 px-2 py-1 text-xs text-ink-2 shadow-sm">
        <span>{lowText}</span>
        <span className="h-2 w-20 rounded-full" style={{ background: `linear-gradient(90deg,${shade(0)},${shade(1)})` }} />
        <span>{highText}</span>
      </div>
    </div>
  );
}
