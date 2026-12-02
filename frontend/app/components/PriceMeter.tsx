import { fairness } from "../lib/fairness";

const TONE = {
  "-2": "text-cheap", "-1": "text-cheap", "0": "text-ink-2", "1": "text-dear", "2": "text-dear",
} as const;

/**
 * Where this price sits against comparable listings in the zone:
 * cheaper on the left (green), pricier on the right (wine).
 */
export default function PriceMeter({ discountPct, title, large = false }: {
  discountPct: number | null | undefined; title?: string; large?: boolean;
}) {
  const f = fairness(discountPct);
  if (!f) return null;
  return (
    <div title={title} className={large ? "" : "max-w-56"}>
      <p className={`${large ? "text-[0.95rem]" : "text-[0.8125rem]"} font-semibold leading-tight ${TONE[String(f.level) as keyof typeof TONE]}`}>
        {f.label}
      </p>
      <div className={`relative mt-1.5 ${large ? "h-2" : "h-1.5"}`} role="img"
        aria-label={`${f.label}. Bara arată prețul de la mai ieftin, în stânga, la mai scump, în dreapta.`}>
        <div className="flex h-full gap-px overflow-hidden rounded-full">
          <span className="flex-1 bg-cheap" />
          <span className="flex-1 bg-cheap-soft" />
          <span className="flex-1 bg-rule-strong" />
          <span className="flex-1 bg-dear-soft" />
          <span className="flex-1 bg-dear" />
        </div>
        <span
          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sheet bg-ink ${large ? "size-4" : "size-3"}`}
          style={{ left: `${f.position * 100}%` }}
        />
      </div>
      {large && (
        <div className="mt-1 flex justify-between text-xs text-ink-3">
          <span>mai ieftin</span><span>media zonei</span><span>mai scump</span>
        </div>
      )}
    </div>
  );
}
