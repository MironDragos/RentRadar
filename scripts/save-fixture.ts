// Usage: npx tsx scripts/save-fixture.ts <id_extern> <name>
// Saves the adView JSON of a live 999.md listing to test/fixtures/adview/<name>.json
import { writeFileSync } from "node:fs";
import { extractAdView } from "../src/scraper/parse.js";

const [id, name] = process.argv.slice(2);
if (!id || !name) throw new Error("usage: save-fixture <id_extern> <name>");
const res = await fetch(`https://999.md/ro/${id}`, {
  headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36" },
});
const adView = extractAdView(await res.text());
if (!adView) throw new Error(`no adView for ${id} (status ${res.status})`);
// Keep only what the parser reads. Never store phones, owner, description or photos
// (the repo is public).
const KEEP = ["id", "title", "price", "offerType", "region", "city", "district", "street", "appartment"];
const KEEP_GROUPS = ["Tipul ofertei", "General", "Caracteristici"];
const a = adView as any;
const slim: any = Object.fromEntries(KEEP.map((k) => [k, a[k] ?? null]));
slim.groups = (a.groups ?? []).filter((g: any) => KEEP_GROUPS.includes(g.title));
writeFileSync(`test/fixtures/adview/${name}.json`, JSON.stringify(slim, null, 2) + "\n");
console.log(`saved ${name} (${id})`);
