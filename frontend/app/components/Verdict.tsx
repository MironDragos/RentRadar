import type { Verdict } from "../lib/verdict";
import { beads } from "../lib/verdict";

/** "−29% (−225 €)" on the price row; nothing for a fair price. */
export function GapBadge({ v }: { v: Verdict | null }) {
  if (!v?.badge) return null;
  return <span className={`tag money ${v.level === "over" ? "tag-over" : "tag-under"}`}>{v.badge}</span>;
}

/** The similar ads as beads on a string; this ad is the large blossom bead. */
export function Beads({ v, large = false }: { v: Verdict; large?: boolean }) {
  const b = beads(v.points, v.value);
  if (!b.dots.length) return null;
  return (
    <div className={`beads ${v.level} ${large ? "beads-lg" : ""}`} aria-hidden="true">
      {b.dots.map((x, i) => <i key={i} style={{ left: `${x}%` }} />)}
      <i className="me" style={{ left: `${b.me}%` }} />
    </div>
  );
}
