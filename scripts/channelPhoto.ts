// Exports the channel photo: the full-detail reversed mark (mark-rev.svg) on Tei
// green, 1024×1024, sized so it reads well when Telegram crops it to a circle.
//   npx tsx scripts/channelPhoto.ts
// Writes frontend/public/brand/channel-photo.png (the channel's photo) and
// bot-photo.jpg (the bot's: Telegram takes only JPG there). Both used by npm run channel:setup.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const BRAND = join(import.meta.dirname, "../frontend/public/brand");
const SIZE = 1024;
const MARK = 700; // the mark's 256-unit box; the pin and arcs stay inside the circle
const TEI = "#285a40";

const svg = readFileSync(join(BRAND, "mark-rev.svg"), "utf8").replace("<svg ", `<svg width="${MARK}" height="${MARK}" `);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
// The mark's drawing sits a little right and low in its box: nudge it to the optical centre.
await page.setContent(`<html><body style="margin:0">
  <div style="width:${SIZE}px;height:${SIZE}px;background:${TEI};display:flex;align-items:center;justify-content:center">
    <div style="width:${MARK}px;height:${MARK}px;transform:translate(-10px,-6px)">${svg}</div>
  </div></body></html>`);
await page.screenshot({ path: join(BRAND, "channel-photo.png") });
await page.screenshot({ path: join(BRAND, "bot-photo.jpg"), type: "jpeg", quality: 92 });
await browser.close();
console.log(`Wrote channel-photo.png and bot-photo.jpg in ${BRAND}`);
