import { chromium } from "playwright";
import { userAgents } from "./userAgents.js";
import { CATEGORIES, CATEGORY_PATH, type Category } from "./categories.js";
import { parseCardPrice, type ListedAd } from "./listPrice.js";
import { duration, num, progress } from "./log.js";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** A progress line every this many pages. */
const LOG_EVERY_PAGES = 25;
/** Empty or failed pages in a row that mean we are past the last page. */
const MAX_BLANK_PAGES = 3;

/** Ads of every category, collected one category after the other. */
export async function collectAllLinks(pages = 9999): Promise<Record<Category, ListedAd[]>> {
  const out = {} as Record<Category, ListedAd[]>;
  for (const c of CATEGORIES) out[c] = await collectLinks(c, pages);
  return out;
}

export async function collectLinks(category: Category, pages = 9999): Promise<ListedAd[]> {
  const randomUA =
    userAgents[Math.floor(Math.random() * userAgents.length)] ?? userAgents[0]!;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ userAgent: randomUA });
  const started = Date.now();
  const ads = new Map<string, ListedAd>();
  let pagesRead = 0;
  let blank = 0;

  for (let i = 0; i < pages; i++) {
    try {
      await page.goto(
        `https://999.md/ro/list/real-estate/${CATEGORY_PATH[category]}?page=${i + 1}`,
      );
      await page.waitForSelector("a h4");

      // Each card is one <a href="/ro/<id>"> holding the title, place and price.
      const cards = await page.evaluate(() => {
        const container = document.querySelector('[data-testid="infinite-ads-list"]');
        if (!container) return [];
        const out: { id: string; text: string }[] = [];
        container.querySelectorAll("a").forEach((a) => {
          const id = a.getAttribute("href")?.split("/ro/")[1]?.split("?")[0];
          if (id && String(Number(id)) === id) out.push({ id, text: a.innerText });
        });
        return out;
      });

      if (cards.length === 0) {
        if (++blank >= MAX_BLANK_PAGES) break;
        await sleep(randomDelay(1000, 3000));
        continue;
      }
      blank = 0;
      pagesRead++;
      for (const { id, text } of cards) {
        const link = `https://999.md/ro/${id}`;
        const price = parseCardPrice(text);
        // The same ad can appear twice (image link + title link): keep a price if any has one.
        if (!ads.get(link)?.price) ads.set(link, { link, price });
      }
      if (pagesRead % LOG_EVERY_PAGES === 0) {
        progress(`${category.padEnd(10)} page ${String(pagesRead).padStart(4)} · ${num(ads.size)} ads`);
      }
    } catch (error: any) {
      progress(`${category.padEnd(10)} page ${i + 1} failed: ${error.message.split("\n")[0]}`);
      if (++blank >= MAX_BLANK_PAGES) {
        progress(`${category.padEnd(10)} ${MAX_BLANK_PAGES} pages in a row failed, stopping here`);
        break;
      }
      await sleep(randomDelay(1000, 3000));
      continue;
    }

    await sleep(randomDelay(400, 1000));
  }

  await browser.close();
  const priced = [...ads.values()].filter((a) => a.price).length;
  progress(
    `${category.padEnd(10)} done: ${num(pagesRead)} pages, ${num(ads.size)} ads` +
      ` (${num(priced)} with a price) in ${duration(Date.now() - started)}`,
  );
  return [...ads.values()];
}
