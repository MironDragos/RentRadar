"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { MapPoints } from "../lib/api";
import { num } from "../lib/format";
import { useT } from "../lib/i18n/client";

export type Point = MapPoints["points"][number];
type Cluster = { lat: number; lon: number; count: number; points: Point[] };

const CHISINAU: [number, number] = [47.0245, 28.8323];
/** Price labels when this many points or fewer are on screen; clusters above. */
const LABELS_UP_TO = 150;
const CELL_PX = 64;

const short = (p: number) => (p >= 10_000 ? `${num(Math.round(p / 1000))}k €` : `${num(p)} €`);

function cluster(map: L.Map, points: Point[]): Cluster[] {
  const zoom = map.getZoom();
  const cells = new Map<string, Cluster>();
  for (const p of points) {
    const px = map.project([p.lat, p.lon], zoom);
    const key = `${Math.floor(px.x / CELL_PX)}:${Math.floor(px.y / CELL_PX)}`;
    const c = cells.get(key);
    if (c) {
      c.lat += (p.lat - c.lat) / (c.count + 1);
      c.lon += (p.lon - c.lon) / (c.count + 1);
      c.count++;
      c.points.push(p);
    } else cells.set(key, { lat: p.lat, lon: p.lon, count: 1, points: [p] });
  }
  return [...cells.values()];
}

const clusterIcon = (c: Cluster) => {
  const under = c.points.filter((p) => p.verdict === "under").length;
  const size = c.count < 10 ? 30 : c.count < 100 ? 36 : 44;
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:#285a40;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font:700 13px var(--font-sans);border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.25);line-height:1">${num(c.count)}${under ? `<span style="font-size:9px;font-weight:400;color:#e6d57c">−${num(under)}</span>` : ""}</div>`,
  });
};

const pinIcon = (p: Point, on: boolean) =>
  L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="pin ${p.verdict ?? ""} ${on ? "on" : ""}">${short(p.price)}</div>` });

function Layer({ points, hover, onPick }: { points: Point[]; hover: number | null; onPick: (id: number) => void }) {
  const [tick, setTick] = useState(0);
  const map = useMapEvents({ zoomend: () => setTick((v) => v + 1), moveend: () => setTick((v) => v + 1) });
  const view = useMemo(() => {
    const b = map.getBounds().pad(0.1);
    const inView = points.filter((p) => b.contains([p.lat, p.lon]));
    return inView.length <= LABELS_UP_TO ? { pins: inView, groups: null } : { pins: null, groups: cluster(map, inView) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, points, tick]);
  if (view.pins) {
    return <>{view.pins.map((p) => (
      <Marker key={`${p.id}-${hover === p.id}`} position={[p.lat, p.lon]} icon={pinIcon(p, hover === p.id)}
        zIndexOffset={hover === p.id ? 1000 : p.verdict === "under" ? 100 : 0} eventHandlers={{ click: () => onPick(p.id) }} />
    ))}</>;
  }
  return <>{view.groups!.map((g) => (
    <Marker key={`${g.points[0]!.id}-${g.count}`} position={[g.lat, g.lon]} icon={clusterIcon(g)}
      eventHandlers={{ click: () => map.flyTo([g.lat, g.lon], Math.min(map.getZoom() + 2, 18), { duration: 0.4 }) }} />
  ))}</>;
}

function Fit({ bounds, fixed }: { bounds: L.LatLngBounds | undefined; fixed: L.LatLngBounds | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (fixed) map.fitBounds(fixed);
    else if (bounds) map.fitBounds(bounds);
  }, [map, bounds, fixed]);
  return null;
}

/** "Search this area": shown once the map is moved; sets the bbox filter. */
function AreaButton({ onSearch }: { onSearch: (b: L.LatLngBounds) => void }) {
  const { t } = useT();
  const [moved, setMoved] = useState(false);
  // Only the person's own moves count, not the map fitting itself to results.
  const map = useMapEvents({ dragend: () => setMoved(true) });
  useEffect(() => {
    const el = map.getContainer();
    const on = () => setMoved(true);
    el.addEventListener("wheel", on, { passive: true });
    el.addEventListener("dblclick", on);
    el.querySelector(".leaflet-control-zoom")?.addEventListener("click", on);
    return () => { el.removeEventListener("wheel", on); el.removeEventListener("dblclick", on); };
  }, [map]);
  if (!moved) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-[1000] flex justify-center">
      <button type="button" className="btn btn-solid pointer-events-auto shadow-md"
        onClick={() => { onSearch(map.getBounds()); setMoved(false); }}>
        {t.search.area}
      </button>
    </div>
  );
}

export default function MapView({ points, hover, onPick, bbox, onArea, className = "" }: {
  points: Point[]; hover: number | null; onPick: (id: number) => void; bbox: string | null;
  onArea: (b: string) => void; className?: string;
}) {
  const bounds = useMemo(() => {
    if (points.length < 2) return undefined;
    return L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])).pad(0.05);
  }, [points]);
  const fixed = useMemo(() => {
    if (!bbox) return undefined;
    const [s, w, n, e] = bbox.split(",").map(Number);
    return L.latLngBounds([s!, w!], [n!, e!]);
  }, [bbox]);
  return (
    <div className={`relative ${className}`}>
      <MapContainer center={CHISINAU} zoom={12} bounds={fixed ?? bounds} scrollWheelZoom className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Layer points={points} hover={hover} onPick={onPick} />
        <Fit bounds={bounds} fixed={fixed} />
        <AreaButton onSearch={(b) => onArea([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((x) => x.toFixed(5)).join(","))} />
      </MapContainer>
    </div>
  );
}
