"use client";

import dynamic from "next/dynamic";

const Inner = dynamic(() => import("./MiniMapInner"), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-sm bg-sheet" />,
});

export default function MiniMap(props: { lat: number; lon: number }) {
  return <Inner {...props} />;
}
