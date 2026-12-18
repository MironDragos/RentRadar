// The Page post images without a browser, for the Vercel crons (no Chromium there):
// satori lays the card out to SVG, resvg turns it into a PNG. Same look as image.ts
// (which fb:draft keeps using on the Mac): logo bar, the shock price, two small cards,
// footer; plus the "piața săptămânii" and "sfat" cards.
//
// Fonts and the logo live in assets/ (vercel.json includeFiles), photos are fetched and
// inlined first, so a missing photo only leaves its box empty.
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { CHEAP_MAX, round10, type Market, type Tip } from "./growth.js";
import type { Pick } from "./pick.js";
import { roDate } from "./image.js";
import { roomsWord, usual } from "./text.js";

const ASSETS = new URL("../../assets/", import.meta.url);
const asset = (p: string) => readFileSync(new URL(p, ASSETS));

let fonts: { name: string; data: Buffer; weight: 400 | 700; style: "normal" }[] | null = null;
const loadFonts = () =>
  (fonts ??= [
    { name: "PT Sans", data: asset("fonts/PT_Sans-Web-Regular.ttf"), weight: 400, style: "normal" },
    { name: "PT Sans", data: asset("fonts/PT_Sans-Web-Bold.ttf"), weight: 700, style: "normal" },
    { name: "PT Serif", data: asset("fonts/PT_Serif-Web-Bold.ttf"), weight: 700, style: "normal" },
  ]);

const MARK = () => `data:image/svg+xml;base64,${asset("brand/mark-rev.svg").toString("base64")}`;

const GREEN = "#285a40";
const PALE = "#a9cfb4";
const BG = "#f3f5f2";
const INK = "#1d2a22";
const GREY = "#3d4c43";
const GOLD = "#e6d57c";

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");

type Node = { type: string; props: Record<string, unknown> };
type Child = Node | string | null | false;

/** A satori element. Every div is a flex box (satori needs it for more than one child). */
function h(type: string, style: Record<string, unknown>, ...children: Child[]): Node {
  const kids = children.filter((c): c is Node | string => c !== null && c !== false);
  return { type, props: { style: type === "img" ? style : { display: "flex", ...style }, children: kids.length === 1 ? kids[0] : kids } };
}
const img = (src: string, style: Record<string, unknown>): Node => ({ type: "img", props: { src, style } });

/** The source photo URL for a stored file name (same CDN as image.ts), or null. */
export const photoUrl = (file: string | undefined, size: "900x900" | "320x240") =>
  file && /^[\w-]+\.(jpe?g|png|webp)$/i.test(file) ? `https://i.simpalsmedia.com/999.md/BoardImages/${size}/${file}` : null;

/** A photo as a data URL (satori can't wait on the network itself); null on any failure. */
export async function fetchPhoto(url: string | null, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png|webp)/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 && buf.length < 5_000_000 ? `data:${type.split(";")[0]};base64,${buf.toString("base64")}` : null;
  } catch {
    return null;
  }
}

function photoBox(src: string | null, style: Record<string, unknown>): Node {
  return src
    ? h("div", { ...style, backgroundImage: `url(${src})`, backgroundSize: "cover", backgroundPosition: "center" })
    : h("div", { ...style, backgroundColor: PALE });
}

function frame(tag: string, main: Node, footer: string): Node {
  return h("div", { width: 1080, height: 1080, flexDirection: "column", backgroundColor: BG, fontFamily: "PT Sans", color: INK },
    h("div", { height: 112, backgroundColor: GREEN, alignItems: "center", padding: "0 56px" },
      img(MARK(), { height: 72, width: 72 }),
      h("div", { marginLeft: 20, fontFamily: "PT Serif", fontWeight: 700, fontSize: 46, color: BG }, "RentRadar"),
      h("div", { marginLeft: "auto", color: PALE, fontSize: 26, fontWeight: 700 }, tag)),
    main,
    h("div", { height: 92, marginTop: "auto", backgroundColor: GREEN, color: BG, alignItems: "center", justifyContent: "center", fontSize: 28, fontWeight: 700 }, footer),
  );
}

/** The offers card: the shock listing big, the others as small cards. `photos` is keyed by listing id. */
export function offersNode(shock: Pick, others: Pick[], footer: string, photos: Map<number, string | null>): Node {
  const card = (p: Pick) =>
    h("div", { flex: 1, backgroundColor: "#fff", borderRadius: 20, overflow: "hidden", border: "2px solid #dfe6e0", height: 290 },
      photoBox(photos.get(p.id) ?? null, { width: 200, height: 290 }),
      h("div", { flexDirection: "column", justifyContent: "center", padding: "24px 22px", flex: 1 },
        h("div", { alignItems: "baseline", color: GREEN, fontWeight: 700 },
          h("span", { fontSize: 50 }, `${num(p.price)} €`), h("span", { fontSize: 22 }, "/lună")),
        h("div", { fontSize: 26, fontWeight: 700, marginTop: 8 }, p.zone),
        h("div", { fontSize: 24, fontWeight: 700, marginTop: 8 }, `${roomsWord(p)} · ${num(p.m2)} m²`),
        h("div", { fontSize: 22, color: GREY, marginTop: 8 }, `de obicei ~${num(usual(p))} €`)));
  const main = h("div", { flex: 1, flexDirection: "column", padding: "44px 56px 0" },
    h("div", { height: 460 },
      photoBox(photos.get(shock.id) ?? null, { width: 500, height: 460, borderRadius: 22 }),
      h("div", { flexDirection: "column", justifyContent: "center", marginLeft: 36, flex: 1 },
        h("div", { alignSelf: "flex-start", backgroundColor: GOLD, fontWeight: 700, fontSize: 34, padding: "8px 18px", borderRadius: 12 },
          `−${Math.round(Math.abs(shock.sim_diff_pct))}% față de zonă`),
        h("div", { alignItems: "baseline", color: GREEN, fontWeight: 700, marginTop: 14 },
          h("span", { fontSize: 112, letterSpacing: -2 }, `${num(shock.price)} €`), h("span", { fontSize: 40 }, "/lună")),
        h("div", { fontSize: 34, color: GREY, marginTop: 14, alignItems: "center" },
          h("span", {}, "de obicei "), h("span", { backgroundColor: GOLD, padding: "0 8px", borderRadius: 6, marginLeft: 8 }, `~${num(usual(shock))} €`)),
        h("div", { flexDirection: "column", fontSize: 30, fontWeight: 700, marginTop: 14 },
          h("div", {}, shock.zone), h("div", {}, `${roomsWord(shock)} · ${num(shock.m2)} m²`)))),
    h("div", { marginTop: 36, gap: 32 }, ...others.map(card)));
  return frame("Chirii sub prețul zonei", main, footer);
}

/** The "piața săptămânii" card. */
export function marketNode(m: Market): Node {
  const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
  const col = (head: string, rows: Market["one"]) =>
    h("div", { flex: 1, flexDirection: "column", backgroundColor: "#fff", border: "2px solid #dfe6e0", borderRadius: 20, padding: "22px 28px" },
      h("div", { fontSize: 30, fontWeight: 700, color: GREEN, marginBottom: 8 }, head),
      ...rows.map((r) => h("div", { justifyContent: "space-between", fontSize: 32, padding: "7px 0", borderTop: "1px solid #e6ebe7" },
        h("span", {}, r.zone), h("span", { fontWeight: 700 }, `${num(round10(r.now))} €`))));
  const main = h("div", { flex: 1, flexDirection: "column", padding: "48px 56px 0" },
    h("div", { fontFamily: "PT Serif", fontWeight: 700, fontSize: 58, color: GREEN }, "Chiria tipică pe sectoare"),
    h("div", { fontSize: 28, color: GREY, marginTop: 20 }, `Mediana chiriei lunare, apartamente din Chișinău, ${dm(m.from)}-${dm(m.to)}`),
    h("div", { gap: 32, marginTop: 28 }, col("1 cameră", m.one), col("2 camere", m.two)),
    h("div", { alignSelf: "flex-start", backgroundColor: GOLD, fontSize: 30, fontWeight: 700, padding: "10px 20px", borderRadius: 12, marginTop: 28 },
      `${num(m.cheapNew)} anunțuri noi până la ${CHEAP_MAX} €/lună în aceste 7 zile`));
  return frame("Piața săptămânii", main, "Scrieți în comentarii zona, camerele și bugetul");
}

/** The "sfat" card: the tip's headline, large. */
export function tipNode(tip: Tip): Node {
  const headline = tip.title.charAt(0).toUpperCase() + tip.title.slice(1);
  const main = h("div", { flex: 1, flexDirection: "column", justifyContent: "center", padding: "48px 56px 60px" },
    h("div", { alignSelf: "flex-start", backgroundColor: GOLD, fontSize: 32, fontWeight: 700, padding: "8px 18px", borderRadius: 12 }, "Sfatul săptămânii"),
    h("div", { fontFamily: "PT Serif", fontWeight: 700, fontSize: 92, lineHeight: 1.1, color: GREEN, marginTop: 28 }, headline));
  return frame("Chirii în Chișinău", main, "Întrebați-ne în comentarii");
}

/** The footer of an offers card. */
export const offersFooter = (day: string, withLinks: boolean) =>
  withLinks ? `Linkurile sunt în primul comentariu · verificate pe ${roDate(day)}` : `Verificate pe ${roDate(day)} · scrieți-ne zona și bugetul`;

/** A 1080×1080 PNG of a card. */
export async function renderCard(node: Node): Promise<Buffer> {
  const svg = await satori(node as any, { width: 1080, height: 1080, fonts: loadFonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng());
}
