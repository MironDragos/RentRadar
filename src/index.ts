import { DB } from "./db/db.js";
import { scrape } from "./scraper/scrape.js";
import type { Listing } from "./types/listing.js";
import { collectLinks } from "./scraper/collectLinks.js";
import { saveListing } from "./services/serviceListings.js";
import { markInactiveSince } from "./repositories/repositoryListings.js";

function simultanios(startIndex: number, count: number, links: string[]) {
  var list = [];
  for (var i = startIndex; i < startIndex + count; i++) {
    list.push(scrape(links[i]).then((r) => (r.ok ? r.listing : undefined)));
  }
  return list;
}
async function run() {
  const runStartDate = new Date();
  const links: string[] = await collectLinks();
  var total_links = links.length;
  const N = 7;
  for (var i = 0; i < links.length; i += N) {
    total_links -= N;
    try {
      const list: Listing[] = await Promise.all(simultanios(i, N, links));

      if (list.length === N && list.every((l) => l !== undefined)) {
        await Promise.all(list.map((l) => saveListing(l)));
      }
      console.log(`It worked for a batch of ${N}. ${total_links} left`);
    } catch (error: any) {
      if (error.message === "RATE_LIMITED") {
        console.log("RATE LIMIT detected — stoped the proccess.");
        break;
      }
      console.log(`Eroare la ${links[i]} deoarece ${error}`);
    }
  }
  console.log("Marking inactive");
  const inactiveCount = await markInactiveSince(DB, runStartDate);
  console.log(`I marked ${inactiveCount} listings inactive.`);
}
await run();
