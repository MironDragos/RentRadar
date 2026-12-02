import { pct } from "../lib/format";

/** "+1,7% în 30 de zile"; nothing when unknown. */
export default function ChangeFigure({ value, suffix = " în 30 de zile" }: { value: number | null; suffix?: string }) {
  if (value === null || !Number.isFinite(value)) return null;
  const v = Math.round(value * 10) / 10;
  const text = `${v > 0 ? "+" : v < 0 ? "−" : ""}${String(Math.abs(v)).replace(".", ",")}%`;
  return (
    <span className={v < 0 ? "text-accent" : "text-ink-2"} title={pct(value)}>
      {text}{suffix}
    </span>
  );
}
