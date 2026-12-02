import { eur, shortDate } from "../../lib/format";

type Step = { date: string; price: number };

const day = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
};

/**
 * Step chart of the asking price: starts at the first price we saw, steps at
 * every change, runs to the last check. Every change is labeled directly.
 */
export default function PriceHistoryChart({ steps, end, suffix = "" }: { steps: Step[]; end: string; suffix?: string }) {
  if (steps.length < 2) return null;
  const W = 640, H = 200, L = 8, R = 92, T = 18, B = 26;
  const x0 = day(steps[0]!.date), x1 = Math.max(day(end), day(steps[steps.length - 1]!.date) + 1);
  const prices = steps.map((s) => s.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const pad = (hi - lo) * 0.15 || hi * 0.05;
  const X = (d: string) => L + ((day(d) - x0) / (x1 - x0)) * (W - L - R);
  const Y = (p: number) => T + (1 - (p - (lo - pad)) / (hi - lo + 2 * pad)) * (H - T - B);

  let path = `M${X(steps[0]!.date)},${Y(steps[0]!.price)}`;
  for (let k = 1; k < steps.length; k++) path += ` H${X(steps[k]!.date)} V${Y(steps[k]!.price)}`;
  const endX = L + (W - L - R);
  path += ` H${endX}`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
      aria-label={`Istoricul prețului: ${steps.map((s) => `${shortDate(s.date)} ${eur(s.price)}`).join(", ")}`}>
      <line x1={L} x2={endX} y1={H - B} y2={H - B} stroke="var(--rule)" />
      <path d={path} fill="none" stroke="var(--ink)" strokeWidth="1.75" />
      {steps.map((s, k) => {
        const down = k > 0 && s.price < steps[k - 1]!.price;
        return (
          <g key={k}>
            <circle cx={X(s.date)} cy={Y(s.price)} r="3.5" fill={down ? "var(--accent)" : "var(--ink)"} />
            <text x={X(s.date)} y={H - B + 16} fontSize="11" fill="var(--ink-2)" textAnchor={k === 0 ? "start" : "middle"}>
              {shortDate(s.date)}
            </text>
          </g>
        );
      })}
      {steps.map((s, k) => (
        <text key={`p${k}`} x={k === steps.length - 1 ? endX + 6 : X(s.date) + 6} y={Y(s.price) - 6} fontSize="12"
          fontWeight={k === steps.length - 1 ? 600 : 400}
          fill={k > 0 && s.price < steps[k - 1]!.price ? "var(--accent)" : "var(--ink)"}>
          {eur(s.price)}{k === steps.length - 1 ? suffix : ""}
        </text>
      ))}
    </svg>
  );
}
