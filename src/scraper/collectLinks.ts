import { chromium } from "playwright";
import { userAgents } from "./userAgents.js";
import { CATEGORIES, CATEGORY_PATH, type Category } from "./categories.js";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Links of every category, collected one category after the other. */
export async function collectAllLinks(pages = 9999): Promise<Record<Category, string[]>> {
  const out = {} as Record<Category, string[]>;
  for (const c of CATEGORIES) out[c] = await collectLinks(c, pages);
  return out;
}

export async function collectLinks(category: Category, pages = 9999): Promise<string[]> {
  const randomUA =
    userAgents[Math.floor(Math.random() * userAgents.length)] ?? userAgents[0]!;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ userAgent: randomUA });

  let preTotalLinks: string[][] = [];
  let maxBlankPages = 3;
  for (var i = 0; i < pages; i++) {
    try {
      await page.goto(
        `https://999.md/ro/list/real-estate/${CATEGORY_PATH[category]}?page=${i + 1}`,
      );
      await page.waitForSelector("a h4");

      const links = (await page.evaluate(() => {
        const container = document.querySelector(
          '[data-testid="infinite-ads-list"]',
        );
        if (!container) {
          return [];
        }
        const ads = new Set();
        container.querySelectorAll("a").forEach((a) => {
          const href = a.getAttribute("href");

          if (href && href.startsWith("/ro/")) {
            const id = href.split("/ro/")[1]?.split("?")[0];

            if (id && String(Number(id)) === id) {
              ads.add("https://999.md/ro/" + id);
            }
          }
        });
        return Array.from(ads);
      })) as string[];
      if (links.length === 0) {
        maxBlankPages--;
        if (maxBlankPages <= 0) {
          console.log("3 tries have failed");
          break;
        }
        await sleep(randomDelay(1000, 3000));
        continue;
      }

      maxBlankPages = 3;
      preTotalLinks.push(links);
      console.log(
        `Am colectat cu succes ${links.length} linkuri. Am colectat pana acum: ${i} de pagini`,
      );
    } catch (error: any) {
      console.log(`Eroare la pagina ${i + 1}: ${error.message}`);
      maxBlankPages--;
      if (maxBlankPages <= 0) {
        console.log("3 erori consecutive. Oprim colectarea.");
        break;
      }
      await sleep(randomDelay(1000, 3000));
      continue;
    }

    await sleep(randomDelay(400, 1000));
  }
  const totalLinks: string[] = [...new Set(preTotalLinks.flat())];

  await browser.close();
  return totalLinks;
}
