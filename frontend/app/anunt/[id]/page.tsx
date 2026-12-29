import type { Metadata } from "next";
import Link from "../../components/Link";
import { notFound, redirect } from "next/navigation";
import ListingCard from "../../components/ListingCard";
import SaveButton from "../../components/SaveButton";
import { Beads, GapBadge } from "../../components/Verdict";
import { getListing, getSimilar, type ListingDetail } from "../../lib/api";
import { eur, eurM2, num } from "../../lib/format";
import { fmt, localize, plural, type Dict, type Lang } from "../../lib/i18n";
import { getT } from "../../lib/i18n/server";
import { photoUrl } from "../../lib/photos";
import { daysSince, isHouse, isSale, per, place, relDate, roomsLabel, shortDate, title, zoneName } from "../../lib/text";
import { comparedLine, verdictOf, where } from "../../lib/verdict";
import { FB_PAGE_URL, zoneSearchHref } from "../../lib/links";
import Gallery from "./Gallery";
import MiniMap from "./MiniMap";
import JsonLd from "../../components/JsonLd";
import { SITE_URL, pageMeta } from "../../lib/seo";
import ShareButton from "./ShareButton";
import PromoClick from "./PromoClick";
import FbPromo from "./FbPromo";
import GroupTextButton from "./GroupTextButton";
import { groupText } from "../../lib/groupText";

type Props = { params: Promise<{ id: string }> };

const OFFER_KEY: Record<string, "sale" | "rent" | "daily"> = { "Vând": "sale", "De închiriat lunar": "rent", "De închiriat pe zi": "daily" };
const isNew = (h: string | null) => !!h && /^Construc/i.test(h);

function buildingWord(t: Dict, h: string | null): string {
  if (!h) return "";
  return isNew(h) ? t.common.newBuild : t.common.oldBuild;
}

function floorWord(t: Dict, x: ListingDetail): string {
  if (!x.floor) return "";
  return x.total_floors ? fmt(t.common.floorOf, { f: x.floor, t: x.total_floors }) : fmt(t.common.floor, { f: x.floor });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, t } = await getT();
  const data = await getListing((await params).id);
  if (!data || "redirectTo" in data) return { title: t.listing.notFound };
  const x = data.listing;
  const what = title(lang, t, x);
  const img = photoUrl(x.images[0], "large");
  return pageMeta(lang, {
    title: `${what}, ${zoneName(lang, x.zone)}, ${eur(x.price)}${per(t, x.offer_type)}`,
    description: fmt(t.listing.metaDesc, { what, zone: zoneName(lang, x.zone) }),
    path: `/anunt/${x.id}`,
    image: img ?? undefined,
    noindex: !x.active,
  });
}

type Event = { date: string | null; kind: "seen" | "down" | "up" | "repost" | "now" | "gone"; text: string };

function story(lang: Lang, t: Dict, x: ListingDetail, history: { date: string; old_price: number; new_price: number }[], reposts: number): Event[] {
  const out: Event[] = [];
  const suffix = per(t, x.offer_type);
  if (x.first_seen) out.push({ date: x.first_seen, kind: "seen", text: t.listing.firstSeen });
  for (const h of history) {
    const down = h.new_price < h.old_price;
    out.push({
      date: h.date, kind: down ? "down" : "up",
      text: fmt(down ? t.listing.cheaper : t.listing.pricier, { from: eur(h.old_price) + suffix, to: eur(h.new_price) + suffix }),
    });
  }
  if (reposts > 0) out.push({ date: null, kind: "repost", text: reposts === 1 ? t.listing.reposted1 : fmt(t.listing.repostedN, { n: reposts }) });
  if (x.active) {
    const d = daysSince(x.first_seen) ?? 0;
    out.push({ date: new Date().toISOString().slice(0, 10), kind: "now", text: fmt(t.listing.stillThere, { n: d, days: plural(lang, d, t.common.days) }) });
  } else {
    out.push({ date: x.last_check, kind: "gone", text: t.listing.retired });
  }
  return out;
}

export default async function ListingPage({ params }: Props) {
  const { id } = await params;
  const { lang, t } = await getT();
  const l = (p: string) => localize(lang, p);
  const data = await getListing(id);
  if (!data) notFound();
  if ("redirectTo" in data) redirect(l(`/anunt/${data.redirectTo}`));

  const { listing: x, history, reposts } = data;
  const sim = x.verdict || x.sim_n ? await getSimilar(x.id, 8) : null;
  const similar = sim && !("redirectTo" in sim) ? sim.items : [];
  const v = verdictOf(lang, t, x);
  const what = title(lang, t, x);
  const suffix = per(t, x.offer_type);
  const sub = [place(lang, t, x), floorWord(t, x), buildingWord(t, x.housing_type)].filter(Boolean).join(" · ");
  const events = story(lang, t, x, history, reposts.length);
  const unit = isSale(x.offer_type) ? t.common.perM2 : suffix;
  const money = (n: number) => (isSale(x.offer_type) ? eur(n) : eur(n));
  const similarWhat = isHouse(x.property_kind) ? t.common.kind[x.property_kind as "house"] ?? t.common.kind.house : roomsLabel(lang, t, x.rooms, x.studio);

  const facts: [string, string][] = [
    [t.listing.f.type, (t.common.kind as Record<string, string>)[x.property_kind] ?? t.common.kind.apartment],
    [t.listing.f.offer, t.listing.offer[OFFER_KEY[x.offer_type] ?? "sale"]],
    ...(x.rooms !== null && !isHouse(x.property_kind) ? [[t.listing.f.rooms, x.rooms === 0 || x.studio ? t.common.studio : String(x.rooms)] as [string, string]] : []),
    ...(x.m2 ? [[t.listing.f.area, `${num(x.m2)} m²`] as [string, string]] : []),
    ...(x.floor ? [[t.listing.f.floor, x.total_floors ? fmt(t.listing.floorVal, { f: x.floor, t: x.total_floors }) : String(x.floor)] as [string, string]] : []),
    ...(x.housing_type ? [[t.listing.f.building, buildingWord(t, x.housing_type)] as [string, string]] : []),
    ...(x.land_area ? [[t.listing.f.land, fmt(t.listing.landVal, { n: String(Number(x.land_area)).replace(".", ",") })] as [string, string]] : []),
    ...(x.levels ? [[t.listing.f.levels, String(x.levels)] as [string, string]] : []),
    ...(x.zone ? [[t.listing.f.zone, zoneName(lang, x.zone)] as [string, string]] : []),
    ...(x.city ? [[t.listing.f.city, x.city] as [string, string]] : []),
    ...(x.posted_at ? [[t.listing.f.posted, shortDate(t, x.posted_at)] as [string, string]] : []),
    ...(x.first_seen ? [[t.listing.f.firstSeen, shortDate(t, x.first_seen)] as [string, string]] : []),
    [t.listing.f.status, x.active ? fmt(t.listing.active, { d: relDate(t, x.last_check) }) : fmt(t.listing.retiredOn, { d: shortDate(t, x.last_check) })],
  ];

  const abs = (p: string) => `${SITE_URL}${l(p)}`;
  const offerKey = OFFER_KEY[x.offer_type] ?? "sale";
  const tip = { sale: "vanzare", rent: "chirie", daily: "zi" }[offerKey];
  const crumbs = [
    { name: "RentRadar", url: abs("/") },
    { name: t.search.title[offerKey], url: abs(`/cauta?tip=${tip}`) },
    ...(x.zone ? [{ name: zoneName(lang, x.zone), url: abs(`${zoneSearchHref(x.zone, x.city)}&tip=${tip}`) }] : []),
    { name: what, url: abs(`/anunt/${x.id}`) },
  ];
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
      },
      {
        "@type": "RealEstateListing",
        name: `${what}, ${zoneName(lang, x.zone)}`,
        url: abs(`/anunt/${x.id}`),
        inLanguage: lang,
        ...(x.first_seen ? { datePosted: x.first_seen } : {}),
        image: x.images.slice(0, 6).map((i) => photoUrl(i, "large")).filter(Boolean),
        about: {
          "@type": isHouse(x.property_kind) ? "SingleFamilyResidence" : "Apartment",
          ...(x.m2 ? { floorSize: { "@type": "QuantitativeValue", value: Number(x.m2), unitCode: "MTK" } } : {}),
          ...(x.rooms ? { numberOfRooms: x.rooms } : {}),
          address: { "@type": "PostalAddress", addressLocality: x.city ?? "Chișinău", ...(x.zone ? { addressRegion: x.zone } : {}), addressCountry: "MD" },
          ...(x.lat && x.lon ? { geo: { "@type": "GeoCoordinates", latitude: x.lat, longitude: x.lon } } : {}),
        },
        offers: {
          "@type": "Offer",
          price: x.price,
          priceCurrency: "EUR",
          businessFunction: offerKey === "sale" ? "http://purl.org/goodrelations/v1#Sell" : "http://purl.org/goodrelations/v1#LeaseOut",
          availability: x.active ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
        },
      },
    ],
  };

  return (
    <main className="mx-auto max-w-[1120px] px-4 pb-28 pt-4 sm:px-6 lg:pb-12">
      <PromoClick id={x.id} />
      <JsonLd data={ld} />
      <Link href={l(x.zone ? zoneSearchHref(x.zone, x.city) : "/cauta")} className="text-ink-2 no-underline hover:text-ink">
        {x.zone ? fmt(t.listing.backZone, { zone: zoneName(lang, x.zone) }) : t.listing.back}
      </Link>

      <div className="mt-3"><Gallery images={x.images} alt={what} /></div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        <div className="min-w-0">
          <h1 className="text-[28px] sm:text-[30px]">{what}</h1>
          {sub && <p className="mt-1 text-ink-2">{sub}</p>}

          {!x.active && (
            <p className="mt-4 rounded-[10px] bg-over-soft px-4 py-2.5 text-[15px] text-over">
              {fmt(t.listing.retiredNote, { d: x.last_check ? fmt(t.listing.lastSeen, { d: shortDate(t, x.last_check) }) : "" })}
            </p>
          )}

          {v ? (
            <section className="panel mt-6 p-5 sm:p-6">
              <h2 className={`text-[19px] ${v.level === "under" ? "text-tei" : v.level === "over" ? "text-over" : ""}`}>{v.label}</h2>
              <p className="mt-1">{v.sentence}.</p>
              <div className="mt-4">
                <Beads v={v} large labels={[t.verdict.cheaper, fmt(t.verdict.typical, { v: `${money(v.median)}${unit}` }), t.verdict.pricier]} />
              </div>
              <p className="mt-3 text-[15px] text-ink-2">
                {fmt(t.verdict.explain, {
                  n: v.n, what: similarWhat.toLowerCase(), lo: Math.round((x.m2 ?? 0) * 0.75), hi: Math.round((x.m2 ?? 0) * 1.25),
                  where: where(lang, t, x.sim_scope, x.zone),
                })}{" "}
                {similar.length > 0 && <a className="link" href="#asemanatoare">{t.verdict.seeSimilar}</a>}
              </p>
            </section>
          ) : (
            <p className="panel mt-6 p-5 text-[15px] text-ink-2">
              {t.verdict.tooFew}{x.sim_n ? ` ${comparedLine(lang, t, x.sim_n)}` : ""}
            </p>
          )}

          {!isSale(x.offer_type) && <FbPromo id={x.id} className="panel mt-6 p-5 lg:hidden" />}

          <section className="panel mt-6 p-5 sm:p-6">
            <h2 className="text-[19px]">{t.listing.history}</h2>
            <ol className="mt-2">
              {events.map((e, i) => (
                <li key={i} className="grid grid-cols-[76px_1fr] gap-3 border-t border-rule py-2 first:border-t-0">
                  <time className="font-serif text-[15px] font-bold text-tei">{e.date ? (e.kind === "now" ? t.common.today : shortDate(t, e.date)) : "—"}</time>
                  <span className={e.kind === "down" ? "font-bold text-tei" : e.kind === "up" ? "font-bold text-over" : ""}>{e.text}</span>
                </li>
              ))}
            </ol>
            {reposts.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-sm text-ink-2">
                {reposts.map((r) => (
                  <li key={r.id}>
                    {shortDate(t, r.first_date)}: <span className="money">{eur(r.price)}{suffix}</span>
                    {r.link && <> · <a className="underline" href={r.link} target="_blank" rel="noopener noreferrer">{t.listing.view999.toLowerCase()}</a></>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel mt-6 p-5 sm:p-6">
            <h2 className="text-[19px]">{t.listing.details}</h2>
            <dl className="mt-2 text-[15px]">
              {facts.map(([k, val]) => (
                <div key={k} className="grid grid-cols-[10rem_1fr] gap-3 border-b border-rule py-2 last:border-b-0">
                  <dt className="text-ink-2">{k}</dt>
                  <dd>{val}</dd>
                </div>
              ))}
            </dl>
          </section>

          {x.lat !== null && x.lon !== null && (
            <section className="panel mt-6 overflow-hidden">
              <h2 className="px-5 pb-3 pt-4 text-[19px]">{t.listing.map}</h2>
              <MiniMap lat={x.lat} lon={x.lon} />
            </section>
          )}
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="panel p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={`price money text-[40px] ${x.active ? "" : "text-ink-3"}`}>{eur(x.price)}<small>{suffix}</small></p>
              <GapBadge v={v} />
            </div>
            {isSale(x.offer_type) && x.price_per_m2 && <p className="money text-[15px] text-ink-2">{fmt(t.listing.perM2, { v: eur(x.price_per_m2) })}</p>}
            {x.link && (
              <a className={`btn mt-4 h-[52px] w-full text-base ${x.active ? "btn-solid" : "btn-ghost"}`} href={x.link} target="_blank" rel="noopener noreferrer">
                {x.active ? t.listing.contact : t.listing.view999}
              </a>
            )}
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <SaveButton id={x.id} withLabel className="w-full" />
              <ShareButton title={what} />
            </div>
            {x.active && <GroupTextButton ro={groupText("ro", x)} ru={groupText("ru", x)} />}
            {(() => {
              const link = (
                <p className="mt-4 text-center text-[14px] text-ink-3">
                  <a className="underline underline-offset-2 hover:text-ink" href={FB_PAGE_URL} rel="noopener">{t.footer.facebook}</a>
                </p>
              );
              // On phones the block sits higher up, under the price verdict.
              return isSale(x.offer_type) ? link : <FbPromo id={x.id} className="mt-4 hidden border-t border-rule pt-4 lg:block">{link}</FbPromo>;
            })()}
          </div>
        </aside>
      </div>

      {similar.length > 0 && sim && !("redirectTo" in sim) && (
        <section id="asemanatoare" className="mt-12 scroll-mt-4">
          <h2 className="text-[24px]">{t.verdict.similarTitle}</h2>
          <p className="mb-4 mt-1 text-ink-2">{fmt(t.verdict.similarLead, { n: sim.n })}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {similar.map((s) => <ListingCard key={s.id} item={s} />)}
          </div>
        </section>
      )}

      {x.link && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-rule bg-sheet px-4 py-2.5 lg:hidden">
          <p className="price money min-w-0 flex-1 truncate text-xl">{eur(x.price)}<small>{suffix}</small></p>
          <a className={`btn h-11 ${x.active ? "btn-solid" : "btn-ghost"}`} href={x.link} target="_blank" rel="noopener noreferrer">
            {x.active ? t.listing.contact : t.listing.view999}
          </a>
        </div>
      )}
    </main>
  );
}
