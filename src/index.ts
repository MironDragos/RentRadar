import { DB } from "./db/db.js";
import { collectAllLinks } from "./scraper/collectLinks.js";
import { scrape } from "./scraper/scrape.js";
import { runScrape } from "./scraper/runScrape.js";
import { saveListing } from "./services/serviceListings.js";

// Full daily run (GitHub Actions cron).
await runScrape({ db: DB, collectLinks: () => collectAllLinks(), scrape, saveListing });
await DB.end();
