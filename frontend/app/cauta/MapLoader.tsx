"use client";

import dynamic from "next/dynamic";
import type { MapPoints } from "../lib/api";
import { num } from "../lib/format";

// Leaflet only runs in the browser and stays out of the list view's bundle.
const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-[70vh] min-h-96 animate-pulse rounded-sm bg-sheet" />,
});

export default function MapLoader({ data }: { data: MapPoints }) {
  return (
    <div className="pt-4">
      {data.points.length > 0 ? (
        <MapView points={data.points} />
      ) : (
        <div className="flex h-64 items-center justify-center rounded-sm border border-dashed border-rule text-sm text-ink-2">
          Niciun anunț din rezultate nu are locația pe hartă.
        </div>
      )}
      <p className="mt-2 text-sm text-ink-2">
        {data.withoutCoords > 0 && (
          <>{num(data.withoutCoords)} {data.withoutCoords === 1 ? "anunț nu are" : "anunțuri nu au"} locație și nu apar pe hartă. </>
        )}
        {data.truncated && <>Harta arată primele {num(data.points.length)} din {num(data.total)}; restrânge filtrele pentru restul.</>}
      </p>
    </div>
  );
}
