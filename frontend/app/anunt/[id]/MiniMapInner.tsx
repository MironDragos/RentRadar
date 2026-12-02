"use client";

import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, TileLayer } from "react-leaflet";

export default function MiniMapInner({ lat, lon }: { lat: number; lon: number }) {
  return (
    <MapContainer center={[lat, lon]} zoom={15} scrollWheelZoom={false} className="h-64 w-full rounded-sm border border-rule">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <CircleMarker center={[lat, lon]} radius={9} pathOptions={{ color: "#fbf9f4", weight: 2, fillColor: "#1b1a17", fillOpacity: 0.95 }} />
    </MapContainer>
  );
}
