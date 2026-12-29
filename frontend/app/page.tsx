import type { Metadata } from "next";
import Link from "./components/Link";
import { pageMeta } from "./lib/seo";
import ListingCard from "./components/ListingCard";
import PhotoOrPlaceholder from "./components/PhotoOrPlaceholder";
import { apiGet, type CardPage, type HomeResponse, type ServiceKey } from "./lib/api";
import { eur, num } from "./lib/format";
import { fmt, localize, plural } from "./lib/i18n";
import { getT } from "./lib/i18n/server";
import { thousands } from "./lib/text";
import { TELEGRAM_CHANNEL } from "./lib/links";
import HomeSearch from "./home/HomeSearch";

const SEARCH: Record<ServiceKey, string> = {
  rent: "/cauta?tip=chirie",
  sale: "/cauta?tip=vanzare&proprietate=apartament",
  houses: "/cauta?tip=vanzare&proprietate=case",
  daily: "/cauta?tip=zi",
};

export async function generateMetadata(): Promise<Metadata> {
  const { lang, t } = await getT();
  return pageMeta(lang, { title: t.meta.title, absolute: true, description: t.meta.description, path: "/" });
}

export default async function Home() {
  const { lang, t } = await getT();
  const l = (p: string) => localize(lang, p);
  const [data, shelf] = await Promise.all([
    apiGet<HomeResponse>("/home"),
    apiGet<CardPage>("/listings", { offer: "rent", verdict: "under", photos: "1", sort: "newest", limit: "8" }),
  ]);
  const trend = data.trend.filter((x) => x.ppm);
  const since = trend.length > 1 ? Math.round(((trend.at(-1)!.ppm! - trend[0]!.ppm!) / trend[0]!.ppm!) * 1000) / 10 : null;

  const helps: { title: string; sub: string; href: string | null; note?: string }[] = [
    { title: t.home.h1, sub: t.home.h1s, href: l("/oferte") },
    { title: t.home.h2, sub: t.home.h2s, href: l("/oferte?mod=ieftinite") },
    { title: t.home.h3, sub: t.home.h3s, href: l("/statistici?tab=vanzare"), note: since !== null ? fmt(t.home.since, { s: `${since > 0 ? "+" : ""}${String(since).replace(".", ",")}` }) : undefined },
    { title: t.home.h4, sub: t.home.h4s, href: TELEGRAM_CHANNEL },
  ];

  return (
    <main className="mx-auto max-w-[1240px] space-y-10 px-4 pb-6 pt-6 sm:space-y-14 sm:px-6 sm:pt-8">
      <HomeSearch data={data} />

      <section>
        <h2 className="text-[26px]">{t.home.segs}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.services.map((s) => (
            <article key={s.key} className="relative grid grid-cols-[110px_1fr] overflow-hidden rounded-[14px] border border-rule bg-sheet hover:border-tei sm:flex sm:flex-col">
              <PhotoOrPlaceholder file={s.photo?.thumb ?? null} alt="" className="h-full w-full sm:aspect-[16/10] sm:h-auto" />
              <div className="flex flex-1 flex-col p-3.5 sm:p-4">
                <h3 className="text-[19px]">
                  <Link href={l(SEARCH[s.key])} className="no-underline after:absolute after:inset-0 hover:underline">{t.services[s.key]}</Link>
                </h3>
                {s.typical !== null && (
                  <p className="mt-1">
                    <span className="price money text-[23px]">{s.key === "sale" || s.key === "houses" ? thousands(t, s.typical) : eur(s.typical)}</span>
                    <span className="text-sm text-ink-2"> {t.home.segCtx[s.key]}</span>
                  </p>
                )}
                <p className="mt-2"><span className="tag tag-under">{fmt(t.home.underBadge, { n: num(s.under) })}</span></p>
                <p className="mt-auto pt-2 text-[15px] font-bold text-tei sm:pt-3">{fmt(t.home.explore, { n: num(s.n), ads: plural(lang, s.n, t.common.ads) })}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {shelf.items.length > 0 && (
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[26px]">{t.home.shelf}</h2>
            <Link href={l("/oferte")} className="link">{t.common.seeAll}</Link>
          </div>
          <div className="-mx-4 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {shelf.items.map((x, i) => (
              <div key={x.id} className="w-[78%] shrink-0 snap-start sm:w-auto"><ListingCard item={x} priority={i < 4} /></div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-[26px]">{t.home.helps}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {helps.map((h) => (
            <div key={h.title} className={`relative rounded-[14px] border p-5 ${h.href ? "border-rule bg-sheet hover:border-tei" : "border-dashed border-rule-strong"}`}>
              <h3 className="text-[19px]">
                {h.href ? <Link href={h.href} className="no-underline after:absolute after:inset-0 hover:underline">{h.title}</Link> : h.title}
              </h3>
              <p className="mt-1 text-ink-2">{h.sub}</p>
              {h.note && <p className={`mt-3 tag ${h.href ? "tag-under" : "tag-rent"}`}>{h.note}</p>}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
