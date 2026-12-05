// Market numbers shared by the site API and the bot (no database here).

/** Sectors (zones) with fewer active listings than this are not shown on their own. */
export const SECTOR_MIN = 5;

const START_TOLERANCE_DAYS = 3;
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** Change of a daily average over 30 days, in % (one decimal); null without both ends. */
export function change30d(trend: { date: string; avgM2: number }[]): number | null {
  if (trend.length < 2) return null;
  const last = trend[trend.length - 1]!;
  const target = dayNum(last.date) - 30;
  // The day 30 days back, or one within 3 days of it; never a much later day.
  const start = trend
    .filter((t) => Math.abs(dayNum(t.date) - target) <= START_TOLERANCE_DAYS)
    .sort((a, b) => Math.abs(dayNum(a.date) - target) - Math.abs(dayNum(b.date) - target))[0];
  if (!start || !start.avgM2) return null;
  return Number((((last.avgM2 - start.avgM2) / start.avgM2) * 100).toFixed(1));
}
