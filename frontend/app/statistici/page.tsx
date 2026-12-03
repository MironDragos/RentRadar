import type { Metadata } from "next";
import Link from "next/link";
import { apiGet, type MarketResponse, type MarketTab } from "../lib/api";
import { eur, num } from "../lib/format";
import { fmt, localize, plural, type Dict, type Lang } from "../lib/i18n";
import { getT } from "../lib/i18n/server";
import { thousands, zoneName } from "../lib/text";

type SP = Record<string, string | string[] | undefined>;
const TABS: MarketTab[] = ["chirie", "vanzare", "case", "zi"];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t.stats.title, description: t.stats.lead };
}

/** Sale prices in thousands keep the tables narrow; rents stay whole. */
const money = (t: Dict, tab: MarketTab, n: number | null | undefined) =>
  n === null || n === undefined ? "—" : tab === "vanzare" || tab === "case" ? thousands(t, n) : eur(n);
const ppm = (n: number | null | undefined) => (n ? `${num(Math.round(n))} €` : "—");
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${String(n).replace(".", ",")}%`);

function Section({ title, cap, children }: { title: string; cap: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="text-[22px]">{title}</h2>
      <p className="mt-1 max-w-[70ch] text-[15px] text-ink-2">{cap}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Table({ head, rows, first = "left" }: { head: string[]; rows: (string | React.ReactNode)[][]; first?: "left" }) {
  void first;
  return (
    <div className="-mx-5 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
      <table className="w-full min-w-[520px] border-collapse text-[15px]">
        <thead>
          <tr className="border-b border-rule text-ink-2">
            {head.map((h, i) => <th key={h} scope="col" className={`py-2 pr-3 font-normal ${i ? "text-right" : "text-left"}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-rule last:border-b-0">
              {r.map((c, j) => j === 0
                ? <th key={j} scope="row" className="py-2 pr-3 text-left font-bold">{c}</th>
                : <td key={j} className="money py-2 pr-3 text-right">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Two lines on one axis: the city and (when chosen) a sector, with a value on each end point. */
function Trend({ lang, t, data, zone, unit }: { lang: Lang; t: Dict; data: MarketResponse["trend"]; zone: string | null; unit: string }) {
  const pts = data.filter((d) => d.city !== null);
  if (pts.length < 2) return <p className="text-ink-2">{t.stats.noData}</p>;
  const W = 640, H = 220, L = 8, R = 92, T = 16, B = 28;
  const vals = pts.flatMap((d) => [d.city, d.zone]).filter((v): v is number => v !== null);
  const lo = Math.min(...vals) * 0.97, hi = Math.max(...vals) * 1.03;
  const x = (i: number) => L + (i / (pts.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = (k: "city" | "zone") => pts.map((d, i) => (d[k] === null ? null : `${x(i)},${y(d[k]!)}`)).filter(Boolean).join(" ");
  const month = (m: string) => t.common.months[Number(m.slice(5, 7)) - 1];
  const end = pts.at(-1)!;
  const hasZone = zone && pts.some((d) => d.zone !== null);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={t.stats.trend}>
        {[0, 0.5, 1].map((f) => <line key={f} x1={L} x2={W - R} y1={T + f * (H - T - B)} y2={T + f * (H - T - B)} stroke="var(--rule)" />)}
        <polyline points={line("city")} fill="none" stroke="var(--tei)" strokeWidth="2" />
        {pts.map((d, i) => <circle key={d.month} cx={x(i)} cy={y(d.city!)} r="4" fill="var(--tei)" stroke="#fff" strokeWidth="2"><title>{`${month(d.month)}: ${num(Math.round(d.city!))} ${unit}`}</title></circle>)}
        {hasZone && <polyline points={line("zone")} fill="none" stroke="#a88f1c" strokeWidth="2" strokeDasharray="5 4" />}
        {hasZone && pts.map((d, i) => d.zone !== null && <circle key={`z${d.month}`} cx={x(i)} cy={y(d.zone)} r="4" fill="#a88f1c" stroke="#fff" strokeWidth="2"><title>{`${month(d.month)}: ${num(Math.round(d.zone))} ${unit}`}</title></circle>)}
        <text x={W - R + 8} y={y(end.city!) + 4} fontSize="13" fontWeight="700" fill="var(--ink)">{num(Math.round(end.city!))} {unit}</text>
        {hasZone && end.zone !== null && <text x={W - R + 8} y={y(end.zone) + 4 + (Math.abs(y(end.zone) - y(end.city!)) < 14 ? 15 : 0)} fontSize="13" fontWeight="700" fill="#7a6812">{num(Math.round(end.zone))} {unit}</text>}
        {pts.map((d, i) => <text key={`m${d.month}`} x={x(i)} y={H - 8} fontSize="12" textAnchor="middle" fill="var(--ink-2)">{month(d.month)}</text>)}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-sm text-ink-2">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-0.5 w-5 bg-tei" />{t.common.wholeCity}</span>
        {hasZone && <span className="inline-flex items-center gap-1.5"><i className="inline-block w-5 border-t-2 border-dashed border-[#a88f1c]" />{zoneName(lang, zone)}</span>}
      </figcaption>
      <table className="sr-only">
        <tbody>{pts.map((d) => <tr key={d.month}><th>{d.month}</th><td>{d.city}</td><td>{d.zone ?? ""}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

/** p20–p80 band with the median marked: how far apart prices are in each sector. */
function Spread({ lo, mid, hi, min, max }: { lo: number; mid: number; hi: number; min: number; max: number }) {
  const x = (v: number) => `${((v - min) / (max - min || 1)) * 100}%`;
  return (
    <div className="relative h-3 min-w-28" aria-hidden="true">
      <div className="absolute inset-y-1 rounded-full bg-tei-soft" style={{ left: x(lo), right: `calc(100% - ${x(hi)})` }} />
      <div className="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded bg-tei" style={{ left: x(mid) }} />
    </div>
  );
}

export default async function StatsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { lang, t } = await getT();
  const tab: MarketTab = TABS.includes(one(sp.tab) as MarketTab) ? (one(sp.tab) as MarketTab) : "chirie";
  const zone = /^[a-z0-9-]+$/.test(one(sp.zona)) ? one(sp.zona) : undefined;
  const m = await apiGet<MarketResponse>(`/market/${tab}`, { zone });
  const c = t.stats.col;
  const k = t.stats.key;
  const l = (q: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const next = { tab, zona: zone ?? null, ...q };
    if (next.tab && next.tab !== "chirie") p.set("tab", next.tab);
    if (next.zona) p.set("zona", next.zona);
    const s = p.toString();
    return localize(lang, s ? `/statistici?${s}` : "/statistici");
  };
  const tabLabel: Record<MarketTab, string> = { chirie: t.services.rentTab, vanzare: t.services.saleTab, case: t.services.housesTab, zi: t.services.dailyTab };
  const sale = tab === "vanzare" || tab === "case";
  const unit = tab === "zi" ? `€${t.common.perNight}` : tab === "chirie" ? `€${t.common.perMonth}` : `€${t.common.perM2}`;
  const sectors = m.sectors.filter((s) => s.n >= 5);
  const spreadMin = Math.min(...sectors.map((s) => s.p20 ?? Infinity));
  const spreadMax = Math.max(...sectors.map((s) => s.p80 ?? 0));
  const chosen = zone ? m.sectors.find((s) => s.slug === zone) : null;
  const left = [t.stats.leftWhat.supply, t.stats.leftWhat.speed, ...(tab === "chirie" ? [t.stats.leftWhat.rentTrend] : [])].join("; ");

  const figures: [string, string][] = [
    [k.active, num(chosen?.n ?? m.key.active)],
    [k.typical, money(t, tab, chosen?.median ?? m.key.median)],
    ...(sale ? [[k.typicalPpm, ppm(chosen?.medianPpm ?? m.key.medianPpm)] as [string, string]] : []),
    [k.under, pct(m.key.underShare)],
    [k.cut, pct(m.key.cutShare)],
  ];

  return (
    <main className="mx-auto max-w-[1120px] space-y-6 px-4 pt-6 sm:px-6">
      <div>
        <h1 className="text-[34px] sm:text-[40px]">{t.stats.title}</h1>
        <p className="mt-1 max-w-[60ch] text-[18px] text-ink-2">{t.stats.lead}</p>
      </div>

      <nav aria-label={t.stats.title} className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {TABS.map((x) => <Link key={x} href={l({ tab: x, zona: null })} aria-current={x === tab ? "page" : undefined} className="chip no-underline">{tabLabel[x]}</Link>)}
      </nav>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[15px] text-ink-2">{t.stats.sector}</span>
        <Link href={l({ zona: null })} aria-current={!zone ? "page" : undefined} className="chip chip-soft chip-sm no-underline aria-[current=page]:bg-tei-soft aria-[current=page]:text-tei aria-[current=page]:font-bold">{t.common.wholeCity}</Link>
        {m.sectors.slice(0, 12).map((s) => (
          <Link key={s.slug} href={l({ zona: s.slug })} aria-current={zone === s.slug ? "page" : undefined}
            className="chip chip-sm no-underline aria-[current=page]:border-tei aria-[current=page]:bg-tei-soft aria-[current=page]:font-bold aria-[current=page]:text-tei">{zoneName(lang, s.zone)}</Link>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {figures.map(([label, v]) => (
          <div key={label} className="panel px-4 py-3">
            <dt className="text-sm text-ink-2">{label}</dt>
            <dd className="price money mt-0.5 text-[26px]">{v}</dd>
          </div>
        ))}
      </dl>

      {tab !== "chirie" && (
        <Section title={t.stats.trend} cap={tab === "case" ? t.stats.trendCapHouses : tab === "zi" ? t.stats.trendCapDaily : t.stats.trendCap}>
          <Trend lang={lang} t={t} data={m.trend} zone={chosen?.zone ?? null} unit={tab === "zi" ? "€" : "€/m²"} />
          <p className="mt-2 text-sm text-ink-3">{t.stats.dataFrom}</p>
        </Section>
      )}

      {tab === "case" ? (
        <Section title={t.stats.housesTable} cap={t.stats.housesCap}>
          <Table head={[c.sector, c.ads, c.typical, c.ppm, c.m2, c.land]}
            rows={sectors.map((s) => [zoneName(lang, s.zone), num(s.n), money(t, tab, s.median), ppm(s.medianPpm), s.medianM2 ? `${num(s.medianM2)} m²` : "—", s.medianLand ? `${String(s.medianLand).replace(".", ",")} ari` : "—"])} />
        </Section>
      ) : (
        <Section title={t.stats.bySector} cap={`${t.stats.bySectorCap} ${t.stats.spreadCap}`}>
          <Table head={[c.sector, c.ads, c.typical, ...(sale ? [c.ppm] : []), c.cheap20, "", c.pricey20]}
            rows={sectors.map((s) => [
              zoneName(lang, s.zone), num(s.n), money(t, tab, s.median), ...(sale ? [ppm(s.medianPpm)] : []),
              sale ? ppm(s.p20) : money(t, tab, s.p20),
              s.p20 && s.p80 ? <Spread lo={s.p20} hi={s.p80} mid={sale ? s.medianPpm ?? s.p20 : s.median ?? s.p20} min={spreadMin} max={spreadMax} /> : "",
              sale ? ppm(s.p80) : money(t, tab, s.p80),
            ])} />
        </Section>
      )}

      {tab !== "case" && (
        <Section title={t.stats.rooms} cap={t.stats.roomsCap}>
          <Table head={[c.rooms, c.ads, c.typical, ...(sale ? [c.ppm] : [])]}
            rows={m.rooms.map((r) => [r.rooms === "4+" ? c.r4 : c[`r${r.rooms}` as "r1"], num(r.n), money(t, tab, r.median), ...(sale ? [ppm(r.medianPpm)] : [])])} />
        </Section>
      )}

      {(tab === "vanzare" || tab === "chirie") && (
        <Section title={t.stats.newOld} cap={t.stats.newOldCap}>
          <Table head={[c.sector, c.newBuild, c.oldBuild, c.gap]}
            rows={sectors.filter((s) => s.newBuild && s.oldBuild).map((s) => {
              const fmtV = (v: number) => (sale ? ppm(v) : eur(v));
              const gap = Math.round(((s.newBuild! - s.oldBuild!) / s.oldBuild!) * 100);
              return [zoneName(lang, s.zone), fmtV(s.newBuild!), fmtV(s.oldBuild!), `${gap > 0 ? "+" : gap < 0 ? "−" : ""}${Math.abs(gap)}%`];
            })} />
        </Section>
      )}

      {tab === "vanzare" && m.yield.length > 0 && (
        <Section title={t.stats.yield} cap={t.stats.yieldCap}>
          <Table head={[c.sector, c.r1, c.r2, c.r3]}
            rows={m.yield.filter((y) => Object.values(y.rooms).some((v) => v !== null)).map((y) => [zoneName(lang, y.zone), pct(y.rooms["1"]), pct(y.rooms["2"]), pct(y.rooms["3"])])} />
        </Section>
      )}

      <Section title={t.stats.cuts} cap={t.stats.cutsCap}>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {([
            [k.cut, pct(m.cuts.share)],
            [k.typicalCut, m.cuts.medianPct === null ? "—" : `−${String(m.cuts.medianPct).replace(".", ",")}%`],
            [k.daysToCut, m.cuts.medianDays === null ? "—" : fmt(t.stats.days, { n: m.cuts.medianDays, days: plural(lang, m.cuts.medianDays, t.common.days) })],
            [k.reposted, pct(m.cuts.repostShare)],
          ] as [string, string][]).map(([label, v]) => (
            <div key={label} className="rounded-[10px] bg-paper px-4 py-3">
              <dt className="text-sm text-ink-2">{label}</dt>
              <dd className="price money mt-0.5 text-[24px]">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <p className="text-[15px] text-ink-2">{fmt(t.stats.left, { what: left })}</p>
      <p className="sr-only">{unit}</p>
    </main>
  );
}
