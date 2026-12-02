import { shortDate } from "../lib/format";

export type Trend = { date: string; value: number; estimated: boolean }[];

const day = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
};

/**
 * Small exact line chart. Days estimated from listing history are drawn as a
 * lighter dashed line; first and last values are labeled directly.
 */
export default function TrendChart({ data, format, label, height = 180 }: {
  data: Trend; format: (n: number) => string; label: string; height?: number;
}) {
  const pts = data.filter((d) => Number.isFinite(d.value) && d.value > 0);
  if (pts.length < 2) {
    return <p className="text-sm text-ink-2">Încă nu sunt destule zile cu date pentru un grafic.</p>;
  }
  const W = 640, H = height, L = 4, R = 84, T = 16, B = 24;
  const x0 = day(pts[0]!.date), x1 = day(pts[pts.length - 1]!.date) || x0 + 1;
  const vals = pts.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.2 || hi * 0.03;
  const X = (d: string) => L + ((day(d) - x0) / Math.max(x1 - x0, 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - T - B);
  const seg = (list: Trend) => list.map((p, i) => `${i ? "L" : "M"}${X(p.date).toFixed(1)},${Y(p.value).toFixed(1)}`).join(" ");

  // Split into estimated and real runs, sharing the boundary point so the line is continuous.
  const runs: { est: boolean; pts: Trend }[] = [];
  for (const p of pts) {
    const last = runs[runs.length - 1];
    if (last && last.est === p.estimated) last.pts.push(p);
    else runs.push({ est: p.estimated, pts: last ? [last.pts[last.pts.length - 1]!, p] : [p] });
  }
  const first = pts[0]!, last = pts[pts.length - 1]!;
  const anyEstimated = pts.some((p) => p.estimated);
  const mid = pts[Math.floor(pts.length / 2)]!;

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`${label}: de la ${format(first.value)} pe ${shortDate(first.date)} la ${format(last.value)} pe ${shortDate(last.date)}`}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="var(--rule)" />
        {runs.map((r, i) => (
          <path key={i} d={seg(r.pts)} fill="none" stroke={r.est ? "var(--ink-3)" : "var(--ink)"}
            strokeWidth={r.est ? 1.5 : 2} strokeDasharray={r.est ? "4 3" : undefined} strokeLinejoin="round" />
        ))}
        <circle cx={X(last.date)} cy={Y(last.value)} r="3.5" fill="var(--ink)" />
        <text x={X(last.date) + 7} y={Y(last.value) + 4} fontSize="13" fontWeight="600" fill="var(--ink)">{format(last.value)}</text>
        <text x={X(first.date)} y={Y(first.value) - 8} fontSize="12" fill="var(--ink-2)">{format(first.value)}</text>
        {[first, mid, last].map((p, i) => (
          <text key={i} x={X(p.date)} y={H - B + 16} fontSize="11" fill="var(--ink-2)"
            textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}>{shortDate(p.date)}</text>
        ))}
      </svg>
      {anyEstimated && (
        <figcaption className="mt-1 text-xs text-ink-3">Linia punctată: estimat din istoricul anunțurilor.</figcaption>
      )}
    </figure>
  );
}
