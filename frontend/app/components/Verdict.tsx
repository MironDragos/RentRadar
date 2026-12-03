import type { Verdict } from "../lib/verdict";

/** "−29% (−225 €)" on the price row; nothing for a fair price. */
export function GapBadge({ v }: { v: Verdict | null }) {
  if (!v?.badge) return null;
  return <span className={`tag money ${v.level === "over" ? "tag-over" : "tag-under"}`}>{v.badge}</span>;
}

/** Share of the similar ads asking less than this one (0 = cheapest, 1 = priciest). */
export function rank(v: Verdict): number {
  const p = v.points;
  if (!p.length) return v.level === "under" ? 0.15 : v.level === "over" ? 0.85 : 0.5;
  const below = p.filter((x) => x < v.value).length;
  const same = p.filter((x) => x === v.value).length;
  return Math.min(0.97, Math.max(0.03, (below + same / 2) / p.length));
}

/**
 * Where the price sits among similar ads: green on the left (cheaper),
 * grey in the middle (usual), red on the right (pricier).
 */
export function Beads({ v, large = false, labels }: { v: Verdict; large?: boolean; labels?: [string, string, string] }) {
  const at = rank(v);
  return (
    <div>
      <div className={`relative ${large ? "h-2.5" : "h-1.5"}`} role="img" aria-label={`${v.label}. ${v.sentence}.`}>
        <div className="flex h-full gap-px overflow-hidden rounded-full">
          <span className="flex-1 bg-[#2f7a4c]" />
          <span className="flex-1 bg-[#a9cfb4]" />
          <span className="flex-1 bg-rule-strong" />
          <span className="flex-1 bg-[#ecb3a4]" />
          <span className="flex-1 bg-over" />
        </div>
        <span className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sheet bg-ink shadow-sm ${large ? "size-5" : "size-3.5"}`}
          style={{ left: `${at * 100}%` }} />
      </div>
      {labels && (
        <div className="mt-1.5 flex justify-between text-sm text-ink-2">
          <span className="text-[#2f7a4c]">{labels[0]}</span><span>{labels[1]}</span><span className="text-over">{labels[2]}</span>
        </div>
      )}
    </div>
  );
}
