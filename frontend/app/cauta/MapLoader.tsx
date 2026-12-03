"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import ListingCard from "../components/ListingCard";
import type { CardItem, MapPoints } from "../lib/api";
import { num } from "../lib/format";
import { fmt, plural } from "../lib/i18n";
import { usePagePath, useT } from "../lib/i18n/client";

// Leaflet only runs in the browser.
const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-[14px] bg-tei-soft" />,
});

/**
 * The results: rows on the left, the map on the right (wide screens), kept
 * in step: hovering a row lights its pin, clicking a pin scrolls to its row.
 * On phones it's one or the other (?vedere=harta).
 */
export default function Results({ items, map, mapOnly, children }: {
  items: CardItem[]; map: MapPoints | null; mapOnly: boolean; children?: React.ReactNode;
}) {
  const { lang, t, href } = useT();
  const router = useRouter();
  const path = usePagePath();
  const sp = useSearchParams();
  const [hover, setHover] = useState<number | null>(null);
  const onPage = new Set(items.map((x) => x.id));
  const pick = (id: number) => {
    if (onPage.has(id)) {
      setHover(id);
      document.getElementById(`r${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else router.push(href(`/anunt/${id}`));
  };
  const onArea = (b: string) => {
    const q = new URLSearchParams(sp.toString());
    q.set("zona_harta", b);
    q.delete("pagina");
    router.push(href(`${path}?${q.toString()}`), { scroll: false });
  };
  const note = map && (map.withoutCoords > 0 || map.truncated) && (
    <p className="mt-2 text-sm text-ink-2">
      {map.withoutCoords > 0 && <>{fmt(t.search.noCoords, { n: num(map.withoutCoords), ads: plural(lang, map.withoutCoords, t.common.ads) })} </>}
      {map.truncated && fmt(t.search.truncated, { n: num(map.points.length) })}
    </p>
  );
  const mapBox = map && (
    <MapView points={map.points} hover={hover} onPick={pick} bbox={sp.get("zona_harta")} onArea={onArea}
      className="h-full overflow-hidden rounded-[14px] border border-rule" />
  );

  return (
    <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <div className={`min-w-0 ${mapOnly ? "hidden lg:block" : ""}`}>
        <div className="space-y-3">
          {items.map((x, i) => (
            <ListingCard key={x.id} item={x} variant="row" priority={i < 3} highlight={hover === x.id} onHover={setHover} />
          ))}
        </div>
        {children}
      </div>
      <div className={`${mapOnly ? "" : "hidden lg:block"}`}>
        <div className={`lg:sticky lg:top-4 ${mapOnly ? "h-[75vh]" : "h-[calc(100dvh-2rem)]"}`}>{mapBox}</div>
        {note}
      </div>
    </div>
  );
}
