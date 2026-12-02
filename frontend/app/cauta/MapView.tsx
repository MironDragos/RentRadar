"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { MapPoints } from "../lib/api";
import { eur, kindLabel, num } from "../lib/format";

type Point = MapPoints["points"][number];
type Cluster = { lat: number; lon: number; count: number; points: Point[] };

const CHISINAU: [number, number] = [47.0245, 28.8323];
const CLUSTER_ABOVE = 500;
const CELL_PX = 56;

/** Groups points into ~56px screen cells at the current zoom (only for big sets). */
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

function clusterIcon(count: number) {
  const size = count < 10 ? 28 : count < 100 ? 34 : 42;
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:var(--ink);color:var(--paper);display:flex;align-items:center;justify-content:center;font:600 12px var(--font-sans);border:2px solid var(--paper)">${num(count)}</div>`,
  });
}

function PointMarker({ p }: { p: Point }) {
  return (
    <CircleMarker center={[p.lat, p.lon]} radius={6}
      pathOptions={{ color: "#fbf9f4", weight: 1.5, fillColor: "#1b1a17", fillOpacity: 0.9 }}>
      <Popup>
        <div style={{ font: "14px var(--font-sans)", minWidth: 140 }}>
          <strong style={{ fontSize: 16 }}>{eur(p.price)}</strong>
          <div style={{ color: "#5d584e" }}>{kindLabel(p.kind)}</div>
          <Link href={`/anunt/${p.id}`} style={{ color: "#1b1a17", textDecoration: "underline" }}>Vezi anunțul</Link>
        </div>
      </Popup>
    </CircleMarker>
  );
}

function Layer({ points }: { points: Point[] }) {
  const [view, setView] = useState(0);
  const map = useMapEvents({ zoomend: () => setView((v) => v + 1), moveend: () => setView((v) => v + 1) });
  const groups = useMemo(
    () => (points.length > CLUSTER_ABOVE ? cluster(map, points) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, points, view],
  );
  if (!groups) return <>{points.map((p) => <PointMarker key={p.id} p={p} />)}</>;
  return (
    <>
      {groups.map((g) =>
        g.count === 1 ? (
          <PointMarker key={g.points[0]!.id} p={g.points[0]!} />
        ) : (
          <Marker key={`${g.points[0]!.id}-${g.count}`} position={[g.lat, g.lon]} icon={clusterIcon(g.count)}
            eventHandlers={{ click: () => map.flyTo([g.lat, g.lon], Math.min(map.getZoom() + 2, 18), { duration: 0.4 }) }}
            title={`${g.count} anunțuri`} />
        ),
      )}
    </>
  );
}

/** react-leaflet reads bounds only at mount; refit when the filtered points change. */
function FitToPoints({ points, bounds }: { points: Point[]; bounds: L.LatLngBounds | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (bounds) map.fitBounds(bounds);
    else if (points.length === 1) map.setView([points[0]!.lat, points[0]!.lon], 15);
  }, [map, points, bounds]);
  return null;
}

export default function MapView({ points }: { points: Point[] }) {
  const bounds = useMemo(() => {
    if (points.length < 2) return undefined;
    return L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])).pad(0.05);
  }, [points]);
  return (
    <MapContainer
      center={points.length === 1 ? [points[0]!.lat, points[0]!.lon] : CHISINAU}
      zoom={12}
      bounds={bounds}
      scrollWheelZoom
      className="h-[70vh] min-h-96 w-full rounded-sm border border-rule"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Layer points={points} />
      <FitToPoints points={points} bounds={bounds} />
    </MapContainer>
  );
}
