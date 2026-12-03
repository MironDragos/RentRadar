/**
 * Plain, line-based output for the scrape run. GitHub Actions has no TTY, so
 * no spinners or carriage returns: short, aligned lines at a steady pace.
 */

export const num = (n: number) => n.toLocaleString("en-US");

export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}

const clock = () => new Date().toISOString().slice(11, 19);

/** A section title: "── 2/3 Reading ads ──────". */
export function section(title: string): void {
  console.log(`\n── ${title} ${"─".repeat(Math.max(4, 60 - title.length))}`);
}

/** A labelled line: "  Links       32,149". */
export function row(label: string, value: string): void {
  console.log(`  ${label.padEnd(12)}${value}`);
}

/** A timestamped progress line. */
export function progress(text: string): void {
  console.log(`  ${clock()}  ${text}`);
}

/** "a 3 · b 1", skipping zero counts; "—" if all are zero. */
export function parts(counts: Record<string, number>): string {
  const s = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k} ${num(n)}`)
    .join(" · ");
  return s || "—";
}
