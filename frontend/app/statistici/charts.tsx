/** Small, plain charts for Statistici: HTML rows that reflow on phones, a tooltip on every mark. */

export type Fmt = (n: number) => string;

/** Each sector's typical price as a dot on its own range (cheapest 20% to priciest 20%). */
export function RangeChart({ rows, fmt, typicalWord, band }: {
  rows: { label: string; lo: number; mid: number; hi: number; n: number }[]; fmt: Fmt; typicalWord: string; band: string;
}) {
  const min = Math.min(...rows.map((r) => r.lo)), max = Math.max(...rows.map((r) => r.hi));
  const x = (v: number) => ((v - min) / (max - min || 1)) * 100;
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-sm text-ink-2">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i className="inline-block size-3 rounded-full border-2 border-white bg-tei shadow-[0_0_0_1px_var(--tei)]" />{typicalWord}</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-6 rounded-full bg-tei-soft" />{band}</span>
      </div>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.label} className="group grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-md px-1 py-1 hover:bg-paper sm:grid-cols-[9rem_1fr_6.5rem]"
            title={`${r.label}: ${fmt(r.lo)} – ${fmt(r.hi)}, ${typicalWord} ${fmt(r.mid)}`}>
            <span className="truncate font-bold">{r.label}</span>
            <span className="relative order-last col-span-2 h-5 sm:order-none sm:col-span-1">
              <span className="absolute inset-y-[5px] rounded-full bg-tei-soft group-hover:bg-[#cfe0d3]" style={{ left: `${x(r.lo)}%`, right: `${100 - x(r.hi)}%` }} />
              <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-tei shadow-[0_0_0_1px_var(--tei)]" style={{ left: `${x(r.mid)}%` }} />
            </span>
            <span className="money text-right font-bold">{fmt(r.mid)}</span>
          </li>
        ))}
      </ul>
      <div className="money mt-1 grid gap-3 text-xs text-ink-3 sm:grid-cols-[9rem_1fr_6.5rem]">
        <span className="hidden sm:block" /><span className="flex justify-between"><span>{fmt(min)}</span><span>{fmt(max)}</span></span>
      </div>
    </div>
  );
}

/** Vertical bars with the value on top; an optional second figure under the label. */
export function Bars({ rows, fmt }: { rows: { label: string; value: number; sub?: string }[]; fmt: Fmt }) {
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <div className="flex h-56 items-end gap-2 sm:gap-6">
      {rows.map((r) => (
        <div key={r.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${r.label}: ${fmt(r.value)}${r.sub ? `, ${r.sub}` : ""}`}>
          <span className="price money text-[15px] sm:text-[20px]">{fmt(r.value)}</span>
          <span className="mt-1 w-full max-w-24 rounded-t-[4px] bg-tei transition-colors hover:bg-tei-hover" style={{ height: `${(r.value / max) * 70}%` }} />
          <span className="mt-2 text-center text-sm font-bold">{r.label}</span>
          {r.sub && <span className="money text-center text-xs text-ink-2">{r.sub}</span>}
        </div>
      ))}
    </div>
  );
}

/** Two values per sector as two dots joined by a line: the gap is the story. */
export function Dumbbell({ rows, fmt, a, b }: {
  rows: { label: string; a: number; b: number }[]; fmt: Fmt; a: string; b: string;
}) {
  const vals = rows.flatMap((r) => [r.a, r.b]);
  const min = Math.min(...vals) * 0.95, max = Math.max(...vals) * 1.02;
  const x = (v: number) => ((v - min) / (max - min || 1)) * 100;
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-sm text-ink-2">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block size-3 rounded-full bg-tei" />{a}</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block size-3 rounded-full bg-[#a88f1c]" />{b}</span>
      </div>
      <ul className="space-y-1">
        {rows.map((r) => {
          const gap = Math.round(((r.a - r.b) / r.b) * 100);
          return (
            <li key={r.label} className="grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-md px-1 py-1 hover:bg-paper sm:grid-cols-[9rem_1fr_4rem]"
              title={`${r.label}: ${a} ${fmt(r.a)}, ${b} ${fmt(r.b)}`}>
              <span className="truncate font-bold">{r.label}</span>
              <span className="relative order-last col-span-2 h-5 sm:order-none sm:col-span-1">
                <span className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-rule-strong" style={{ left: `${Math.min(x(r.a), x(r.b))}%`, right: `${100 - Math.max(x(r.a), x(r.b))}%` }} />
                <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#a88f1c]" style={{ left: `${x(r.b)}%` }} />
                <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-tei" style={{ left: `${x(r.a)}%` }} />
              </span>
              <span className={`money text-right text-sm font-bold ${gap > 0 ? "text-tei" : gap < 0 ? "text-[#7a6812]" : "text-ink-2"}`}>
                {gap > 0 ? "+" : gap < 0 ? "−" : ""}{Math.abs(gap)}%
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Sector × rooms grid; one green, lighter to darker as the value grows. */
export function Heat({ rows, cols, fmt, low, high }: {
  rows: { label: string; values: (number | null)[] }[]; cols: string[]; fmt: Fmt; low: string; high: string;
}) {
  const vals = rows.flatMap((r) => r.values).filter((v): v is number => v !== null);
  const min = Math.min(...vals), max = Math.max(...vals);
  const mix = (v: number) => {
    const f = (v - min) / (max - min || 1);
    const from = [0xe2, 0xec, 0xe4], to = [0x28, 0x5a, 0x40];
    return { bg: `rgb(${from.map((c, i) => Math.round(c + (to[i]! - c) * f)).join(",")})`, dark: f > 0.55 };
  };
  return (
    <div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `minmax(5.5rem,9rem) repeat(${cols.length}, minmax(0,1fr))` }}>
        <span />
        {cols.map((c) => <span key={c} className="pb-1 text-center text-sm text-ink-2">{c}</span>)}
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <span className="truncate self-center pr-2 font-bold">{r.label}</span>
            {r.values.map((v, i) => {
              if (v === null) return <span key={i} className="rounded-[6px] bg-paper py-2 text-center text-sm text-ink-3">—</span>;
              const c = mix(v);
              return (
                <span key={i} title={`${r.label}, ${cols[i]}: ${fmt(v)}`} className={`money rounded-[6px] py-2 text-center text-sm font-bold ${c.dark ? "text-white" : "text-ink"}`} style={{ background: c.bg }}>
                  {fmt(v)}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs text-ink-2">
        <span>{low} {fmt(min)}</span>
        <span className="h-2 w-32 rounded-full" style={{ background: "linear-gradient(90deg,#e2ece4,#285a40)" }} />
        <span>{fmt(max)} {high}</span>
      </div>
    </div>
  );
}
