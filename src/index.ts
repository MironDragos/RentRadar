import { DB } from "./db/db.js";
import { collectAllLinks } from "./scraper/collectLinks.js";
import { scrape } from "./scraper/scrape.js";
import { runScrape } from "./scraper/runScrape.js";
import { saveListing } from "./services/serviceListings.js";

// Nightly run (GitHub Actions cron). The job is killed at 340 min; stop reading
// ad pages well before that so the run always finishes (site snapshot, stats).
const DEADLINE_MIN = Number(process.env.SCRAPE_DEADLINE_MIN ?? 300);
await runScrape({
  db: DB,
  collectLinks: () => collectAllLinks(),
  scrape,
  saveListing,
  deadline: new Date(Date.now() + DEADLINE_MIN * 60_000),
});

await DB.end();
