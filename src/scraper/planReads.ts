import type { ListedAd } from "./listPrice.js";

/** What the database knows about an ad that is already stored. */
export type KnownAd = {
  priceOriginal: number | null;
  currency: string | null;
  /** When the ad's page was last fully read; null if never (or before this was tracked). */
  scrapedAt: Date | null;
  /**
   * False when the stored price can't be compared with the ad's list price:
   * the apartment's price comes from a newer repost, or the ad was rejected
   * (not stored). Such ads wait for the weekly full read.
   */
  comparePrice: boolean;
};

/** Why an ad page is opened tonight. */
export type ReadReason = "new" | "price" | "weekly";

export type ReadPlan = {
  /** Links to open, older ads (lower ids) first. */
  links: string[];
  counts: Record<ReadReason, number> & { skipped: number };
};

/** Every ad is fully re-read at least this often (photos, description, other edits). */
export const FULL_READ_EVERY_DAYS = 7;

const idNum = (link: string) => Number(link.split("/").pop()?.split("?")[0]) || 0;

/**
 * Picks the ad pages worth opening tonight:
 *  - new: not in the database yet
 *  - price: the list shows a different price than we have (or none we can read)
 * Recently rejected ads (bad data) count as known, so they aren't re-read nightly.
 *  - weekly: not fully read for a week, oldest first, at most `maxWeekly`
 * Everything else is unchanged and only marked as seen.
 */
export function planReads(
  listed: ListedAd[],
  known: Map<string, KnownAd>,
  opts: { now: Date; maxWeekly: number },
): ReadPlan {
  const counts = { new: 0, price: 0, weekly: 0, skipped: 0 };
  const read: string[] = [];
  const due: { link: string; scrapedAt: number }[] = [];
  const dueBefore = opts.now.getTime() - FULL_READ_EVERY_DAYS * 86_400_000;

  for (const ad of listed) {
    const row = known.get(String(idNum(ad.link)));
    if (!row) {
      counts.new++;
      read.push(ad.link);
    } else if (row.comparePrice && priceMoved(ad, row)) {
      counts.price++;
      read.push(ad.link);
    } else {
      const at = row.scrapedAt ? row.scrapedAt.getTime() : 0;
      if (at < dueBefore) due.push({ link: ad.link, scrapedAt: at });
      else counts.skipped++;
    }
  }

  // Oldest full read first; the rest wait for the next nights.
  due.sort((a, b) => a.scrapedAt - b.scrapedAt);
  for (const [i, d] of due.entries()) {
    if (i < opts.maxWeekly) {
      counts.weekly++;
      read.push(d.link);
    } else counts.skipped++;
  }

  // Older ads first: an old ad that is still online is seen before any newer
  // copy of it, so the copy isn't mistaken for a repost.
  read.sort((a, b) => idNum(a) - idNum(b));
  return { links: read, counts };
}

function priceMoved(ad: ListedAd, row: KnownAd): boolean {
  if (!ad.price || row.priceOriginal === null || row.currency === null) return true;
  return ad.price.amount !== row.priceOriginal || ad.price.currency !== row.currency;
}
