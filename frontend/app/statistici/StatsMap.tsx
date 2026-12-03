"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useT } from "../lib/i18n/client";
import type { Spot } from "./PriceMap";

const PriceMap = dynamic(() => import("./PriceMap"), {
  ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-tei-soft" />,
});

/** Sector prices on the map; clicking a sector filters the whole page to it. */
export default function StatsMap({ spots, chosen, lowText, highText }: { spots: Spot[]; chosen: string; lowText: string; highText: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { href } = useT();
  const pick = (slug: string) => {
    const q = new URLSearchParams(sp.toString());
    if (slug) q.set("zona", slug); else q.delete("zona");
    router.push(href(`/statistici${q.size ? `?${q.toString()}` : ""}`), { scroll: false });
  };
  return <PriceMap spots={spots} chosen={chosen} onPick={pick} lowText={lowText} highText={highText} />;
}
