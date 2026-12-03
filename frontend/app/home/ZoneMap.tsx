"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";

export type ZoneLabel = { slug: string; name: string; lat: number; lon: number; value: string | null; n: number };

/** Rough label size in px, enough to keep labels from piling on each other. */
const box = (z: ZoneLabel) => ({ w: 18 + (z.name.length + (z.value?.length ?? 1)) * 6.6, h: 24 });

/**
 * Places the busiest sectors first; a label that would overlap one already
 * placed moves down or up a step, and is dropped if it still doesn't fit.
 */
function untangle(map: L.Map, zones: ZoneLabel[]): (ZoneLabel & { at: L.LatLng })[] {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const out: (ZoneLabel & { at: L.LatLng })[] = [];
  const hit = (a: { x: number; y: number; w: number; h: number }) =>
    placed.some((b) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 4 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 2);
  for (const z of [...zones].sort((a, b) => b.n - a.n)) {
    const p = map.latLngToLayerPoint([z.lat, z.lon]);
    const { w, h } = box(z);
    for (const dy of [0, 26, -26, 52, -52]) {
      const r = { x: p.x, y: p.y + dy, w, h };
      if (!hit(r)) {
        placed.push(r);
        out.push({ ...z, at: map.layerPointToLatLng([p.x, p.y + dy]) });
        break;
      }
    }
  }
  return out;
}

function Labels({ zones, chosen, onPick }: { zones: ZoneLabel[]; chosen: string; onPick: (slug: string) => void }) {
  const map = useMap();
  const [tick, setTick] = useState(0);
  useMapEvents({ zoomend: () => setTick((x) => x + 1) });
  const laid = useMemo(() => untangle(map, zones), [map, zones, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{laid.map((z) => (
    <Marker key={`${z.slug}-${tick}`} position={z.at} keyboard={false}
      icon={L.divIcon({
        className: "", iconSize: [0, 0],
        html: `<div class="zone-pin ${chosen === z.slug ? "on" : chosen ? "dim" : ""}"><b>${z.name}</b> <span>${z.value ?? "—"}</span></div>`,
      })}
      eventHandlers={{ click: () => onPick(chosen === z.slug ? "" : z.slug) }} />
  ))}</>;
}

function Fit({ zones }: { zones: ZoneLabel[] }) {
  const map = useMap();
  useEffect(() => {
    if (zones.length > 1) map.fitBounds(L.latLngBounds(zones.map((z) => [z.lat, z.lon] as [number, number])).pad(0.12));
  }, [map, zones.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function ZoneMap({ zones, chosen, onPick }: { zones: ZoneLabel[]; chosen: string; onPick: (slug: string) => void }) {
  return (
    <MapContainer center={[47.0245, 28.8323]} zoom={12} scrollWheelZoom={false} className="h-full w-full">
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Fit zones={zones} />
      <Labels zones={zones} chosen={chosen} onPick={onPick} />
    </MapContainer>
  );
}
