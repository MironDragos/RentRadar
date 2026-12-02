import { eurM2, pct } from "../../lib/format";

/** This listing's €/m² against its comparison group's average, as two labeled bars. */
export default function ZoneComparison({ ppm, avg, group }: { ppm: number; avg: number; group: string }) {
  const max = Math.max(ppm, avg) * 1.08;
  const diff = (ppm / avg - 1) * 100;
  const cheaper = diff < 0;
  const rows: [string, number, boolean][] = [["Acest anunț", ppm, true], [`Media: ${group}`, avg, false]];
  return (
    <div>
      <p className="text-sm">
        {Math.abs(diff) < 1 ? "La nivelul mediei" : (
          <span className={cheaper ? "font-semibold text-accent" : "font-semibold"}>
            {pct(Math.abs(diff))} {cheaper ? "sub" : "peste"} medie
          </span>
        )}{" "}
        <span className="text-ink-2">pentru {group}.</span>
      </p>
      <div className="mt-3 space-y-2">
        {rows.map(([label, v, own]) => (
          <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-sm">
            <div>
              <div className="mb-0.5 text-ink-2">{label}</div>
              <div className="h-2.5 rounded-xs bg-rule/60">
                <div className={`h-full rounded-xs ${own ? (cheaper ? "bg-accent" : "bg-ink") : "bg-ink-3"}`}
                  style={{ width: `${(v / max) * 100}%` }} />
              </div>
            </div>
            <span className="money self-end">{eurM2(v)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
