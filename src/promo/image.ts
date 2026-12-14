// The 1080×1080 post image: logo, the shock offer's price, two small cards, footer.
// Rendered from HTML with Playwright's Chromium (already a dependency of the scraper).
import { readFileSync } from "node:fs";
import type { Pick } from "./pick.js";
import { roomsWord, usual } from "./text.js";

const BRAND = new URL("../../frontend/public/brand/", import.meta.url);
const PHOTO = (file: string | undefined, size: "900x900" | "320x240") =>
  file && /^[\w-]+\.(jpe?g|png|webp)$/i.test(file) ? `https://i.simpalsmedia.com/999.md/BoardImages/${size}/${file}` : null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "&#8239;");

/** "14.12.2026" from "2026-12-14". */
export const roDate = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

function photoBox(url: string | null, cls: string): string {
  return url
    ? `<div class="${cls}" style="background-image:url('${url}')"></div>`
    : `<div class="${cls} empty"></div>`;
}

export function postHtml(shock: Pick, others: Pick[], day: string): string {
  const mark = `data:image/svg+xml;base64,${readFileSync(new URL("mark-rev.svg", BRAND)).toString("base64")}`;
  const card = (p: Pick) => `
    <div class="card">
      ${photoBox(PHOTO(p.images[0], "320x240"), "cphoto")}
      <div class="cbody">
        <div class="cprice">${num(p.price)} €<small>/lună</small></div>
        <div class="cmeta">${esc(p.zone)}</div>
        <div class="cmeta2">${esc(roomsWord(p))} · ${num(p.m2)}&nbsp;m²</div>
        <div class="cusual">de obicei ~${num(usual(p))} €</div>
      </div>
    </div>`;
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=PT+Serif:wght@700&family=PT+Sans:wght@400;700&display=block" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1080px; height: 1080px; background: #f3f5f2; font-family: "PT Sans", "Helvetica Neue", Arial, sans-serif; color: #1d2a22; display: flex; flex-direction: column; }
  header { height: 112px; background: #285a40; display: flex; align-items: center; gap: 20px; padding: 0 56px; }
  header img { height: 72px; }
  header .word { font-family: "PT Serif", Georgia, serif; font-weight: 700; font-size: 46px; color: #f3f5f2; }
  header .tag { margin-left: auto; color: #a9cfb4; font-size: 26px; font-weight: 700; }
  main { flex: 1; padding: 44px 56px 0; display: flex; flex-direction: column; gap: 36px; }
  .hero { display: flex; gap: 36px; align-items: stretch; height: 460px; }
  .hphoto { flex: 0 0 500px; border-radius: 22px; background: #a9cfb4 center/cover no-repeat; }
  .hphoto.empty, .cphoto.empty { background: #a9cfb4; }
  .htext { display: flex; flex-direction: column; justify-content: center; gap: 14px; }
  .pct { align-self: flex-start; background: #e6d57c; color: #1d2a22; font-weight: 700; font-size: 34px; padding: 8px 18px; border-radius: 12px; }
  .price { font-weight: 700; font-size: 112px; line-height: 1; color: #285a40; letter-spacing: -2px; }
  .price small { font-size: 40px; font-weight: 700; letter-spacing: 0; }
  .usual { font-size: 34px; color: #3d4c43; }
  .usual b { background: #e6d57c; padding: 0 8px; border-radius: 6px; }
  .meta { font-size: 30px; font-weight: 700; color: #1d2a22; line-height: 1.3; }
  .cards { display: flex; gap: 32px; }
  .card { flex: 1; display: flex; background: #fff; border-radius: 20px; overflow: hidden; border: 2px solid #dfe6e0; height: 290px; }
  .cphoto { flex: 0 0 200px; background: #a9cfb4 center/cover no-repeat; }
  .cbody { padding: 24px 22px; display: flex; flex-direction: column; justify-content: center; gap: 8px; min-width: 0; }
  .cprice { font-weight: 700; font-size: 50px; color: #285a40; line-height: 1; }
  .cprice small { font-size: 22px; font-weight: 700; }
  .cmeta { font-size: 26px; font-weight: 700; white-space: nowrap; }
  .cmeta2 { font-size: 24px; font-weight: 700; white-space: nowrap; }
  .cusual { font-size: 22px; color: #3d4c43; }
  footer { height: 92px; margin-top: auto; background: #285a40; color: #f3f5f2; display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 700; }
</style></head><body>
  <header><img src="${mark}" alt=""><span class="word">RentRadar</span><span class="tag">Chirii sub prețul zonei</span></header>
  <main>
    <div class="hero">
      ${photoBox(PHOTO(shock.images[0], "900x900"), "hphoto")}
      <div class="htext">
        <div class="pct">−${Math.round(Math.abs(shock.sim_diff_pct))}% față de zonă</div>
        <div class="price">${num(shock.price)} €<small>/lună</small></div>
        <div class="usual">de obicei <b>~${num(usual(shock))} €</b></div>
        <div class="meta">${esc(shock.zone)}<br>${esc(roomsWord(shock))} · ${num(shock.m2)}&nbsp;m²</div>
      </div>
    </div>
    <div class="cards">${others.map(card).join("")}</div>
  </main>
  <footer>Linkurile sunt în primul comentariu · verificate pe ${roDate(day)}</footer>
</body></html>`;
}

/** Renders the post image to a PNG file. */
export async function renderPng(html: string, file: string): Promise<void> {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1080 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: "networkidle", timeout: 30_000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready).catch(() => {});
    await page.screenshot({ path: file, clip: { x: 0, y: 0, width: 1080, height: 1080 } });
  } finally {
    await browser.close();
  }
}
