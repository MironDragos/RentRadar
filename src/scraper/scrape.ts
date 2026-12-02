import type { Listing } from "../types/listing.js";
import { userAgents } from "./userAgents.js";
import { extractAdView, parseAdView } from "./parse.js";

export type ScrapeResult =
  | { ok: true; listing: Listing }
  | { ok: false; reason: string; raw?: unknown };

const randomUA =
  userAgents[Math.floor(Math.random() * userAgents.length)] ?? userAgents[0]!;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Fetches one listing page and parses it.
 * Throws only Error("RATE_LIMITED"); every other problem is a { ok: false } result.
 */
export async function scrape(link: string): Promise<ScrapeResult> {
  const response = await fetch(link, { headers: { "User-Agent": randomUA } });

  if (
    response.url.includes("999.md_request_limit.html") ||
    response.status === 429
  ) {
    throw new Error("RATE_LIMITED");
  }

  const adView = extractAdView(await response.text());
  // A non-200 page (blocked, captcha, server error) says nothing about the ad:
  // throw so the run keeps the listing alive instead of letting it go inactive.
  if (!adView && response.status !== 200) throw new Error(`HTTP_${response.status}`);
  if (!adView) return { ok: false, reason: `no_adview_http_${response.status}` };

  const parsed = parseAdView(adView);
  await sleep(randomDelay(400, 1000));
  if (parsed.ok === true) return parsed;
  return { ok: false, reason: (parsed as { reason: string }).reason, raw: adView };
}
