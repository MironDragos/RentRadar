import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Badge from "../../components/Badge";
import PriceMeter from "../../components/PriceMeter";
import CardGrid from "../../components/CardGrid";
import ListingCard, { priceSuffix, signals } from "../../components/ListingCard";
import SaveButton from "../../components/SaveButton";
import { getListing, type ListingDetail } from "../../lib/api";
import { eur, eurM2, isHouseKind, kindLabel, num, relDate, shortDate } from "../../lib/format";
import { photoUrl } from "../../lib/photos";
import { zoneHref, zoneSearchHref } from "../../lib/links";
import Gallery from "./Gallery";
import MiniMap from "./MiniMap";
import PriceHistoryChart from "./PriceHistoryChart";
import ShareButton from "./ShareButton";
import ZoneComparison from "./ZoneComparison";

type Props = { params: Promise<{ id: string }> };

const OFFER: Record<string, string> = { "Vând": "Vânzare", "De închiriat lunar": "Chirie lunară", "De închiriat pe zi": "Chirie pe zi" };
const HOUSING: Record<string, string> = { "Construcţii noi": "Construcție nouă", "Construcții noi": "Construcție nouă", Secundar: "Secundar" };

function headline(x: ListingDetail): string {
  const m2 = x.m2 ? `${num(x.m2)} m²` : "";
  if (isHouseKind(x.property_kind)) {
    return [kindLabel(x.property_kind), m2, x.land_area ? `${String(Number(x.land_area)).replace(".", ",")} ari teren` : ""].filter(Boolean).join(", ");
  }
  if (x.property_kind === "room") return ["Cameră", m2].filter(Boolean).join(", ");
  const rooms = x.rooms ? `Apartament cu ${x.rooms === 1 ? "o cameră" : `${x.rooms} camere`}` : "Apartament";
  return [rooms, m2].filter(Boolean).join(", ");
}

function groupLabel(x: ListingDetail): string {
  const g = isHouseKind(x.property_kind) ? "case" : x.property_kind === "room" ? "camere" :
    (x.rooms ?? 1) >= 4 ? "4+ camere" : (x.rooms ?? 1) === 1 ? "1 cameră" : `${x.rooms} camere`;
  return x.zone ? `${g}, ${x.zone}` : g;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await getListing((await params).id);
  if (!data || "redirectTo" in data) return { title: "Anunț" };
  const x = data.listing;
  const title = `${[headline(x), x.zone].filter(Boolean).join(", ")} — ${eur(x.price)}${priceSuffix(x.offer_type)}`;
  const img = photoUrl(x.images[0], "large");
  return {
    title,
    description: `${OFFER[x.offer_type] ?? ""} ${headline(x)}${x.zone ? ` în ${x.zone}` : ""}. Istoricul prețului și comparația cu media zonei.`,
    openGraph: img ? { images: [img] } : undefined,
  };
}

export default async function ListingPage({ params }: Props) {
  const { id } = await params;
  const data = await getListing(id);
  if (!data) notFound();
  if ("redirectTo" in data) redirect(`/anunt/${data.redirectTo}`);

  const { listing: x, history, reposts, similar } = data;
  const isRent = x.offer_type !== "Vând";
  const suffix = priceSuffix(x.offer_type);
  const initial = history.length ? history[0]!.old_price : x.price;
  const start = [x.first_seen, history[0]?.date].filter((d): d is string => !!d).sort()[0];
  const steps = start ? [{ date: start, price: initial }, ...history.map((h) => ({ date: h.date, price: h.new_price }))] : [];
  const today = new Date().toISOString().slice(0, 10);
  const end = x.active ? today : x.last_check ?? today;
  const address = [x.street, x.house_number].filter(Boolean).join(" ");
  const tags = signals(x);

  const facts: [string, React.ReactNode][] = [
    ["Tip", kindLabel(x.property_kind)],
    ["Ofertă", OFFER[x.offer_type] ?? x.offer_type],
    ...(x.rooms && !isHouseKind(x.property_kind) ? [["Camere", String(x.rooms)] as [string, string]] : []),
    ...(x.m2 ? [["Suprafață", `${num(x.m2)} m²`] as [string, string]] : []),
    ...(x.floor ? [["Etaj", x.total_floors ? `${x.floor} din ${x.total_floors}` : String(x.floor)] as [string, string]] : []),
    ...(x.housing_type && HOUSING[x.housing_type] ? [["Fond", HOUSING[x.housing_type]!] as [string, string]] : []),
    ...(x.land_area ? [["Teren", `${String(Number(x.land_area)).replace(".", ",")} ari`] as [string, string]] : []),
    ...(x.levels ? [["Niveluri", String(x.levels)] as [string, string]] : []),
    ...(x.zone ? [["Zona", <Link key="z" className="underline" href={zoneHref(x.zone, x.city)}>{x.zone}</Link>] as [string, React.ReactNode]] : []),
    ...(x.city ? [["Oraș", x.city] as [string, string]] : []),
    ...(address ? [["Adresă", address] as [string, string]] : []),
    ...(x.posted_at ? [["Publicat pe 999.md", shortDate(x.posted_at)] as [string, string]] : []),
    ...(x.first_seen ? [["Văzut prima dată", shortDate(x.first_seen)] as [string, string]] : []),
    ["Stare", x.active ? `Activ, verificat ${relDate(x.last_check)}` : `Retras (ultima dată ${shortDate(x.last_check)})`],
  ];

  const keyFacts: [string, string][] = [
    ...(isHouseKind(x.property_kind)
      ? (x.land_area ? [["Teren", `${String(Number(x.land_area)).replace(".", ",")} ari`] as [string, string]] : [])
      : x.rooms ? [["Camere", String(x.rooms)] as [string, string]] : []),
    ...(x.m2 ? [["Suprafață", `${num(x.m2)} m²`] as [string, string]] : []),
    ...(x.floor ? [["Etaj", x.total_floors ? `${x.floor} / ${x.total_floors}` : String(x.floor)] as [string, string]] : []),
    ...(isHouseKind(x.property_kind) && x.levels ? [["Niveluri", String(x.levels)] as [string, string]] : []),
  ];
  const place = [x.zone, x.city !== x.zone ? x.city : null].filter(Boolean).join(", ");
  const cta = x.active ? "Vezi telefonul pe 999.md" : "Vezi anunțul pe 999.md";

  return (
    <main className="mx-auto max-w-7xl px-4 pb-28 pt-4 sm:px-6 lg:pb-12">
      <Link href={x.zone ? zoneSearchHref(x.zone, x.city) : "/cauta"} className="inline-flex min-h-10 items-center text-[0.95rem] font-medium underline decoration-rule-strong underline-offset-4 hover:decoration-ink">
        ← {x.zone ? `Toate anunțurile din ${x.zone}` : "Înapoi la căutare"}
      </Link>

      <div className="mt-2 grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)] lg:items-start">
        <div className="min-w-0">
          <Gallery images={x.images} alt={headline(x)} />
        </div>

        <aside className="panel p-4 sm:p-5 lg:sticky lg:top-4">
          {!x.active && (
            <p className="mb-3 rounded-sm bg-paper px-3 py-2 text-sm font-medium text-ink-2">
              Anunțul a fost retras de pe 999.md{x.last_check ? ` (ultima dată văzut pe ${shortDate(x.last_check)})` : ""}.
            </p>
          )}
          <p className="money">
            <span className={`text-[2.1rem] font-bold leading-none ${x.active ? "" : "text-ink-3"}`}>{eur(x.price)}</span>
            {suffix && <span className="text-lg font-medium text-ink-2">{suffix}</span>}
          </p>
          {!isRent && x.price_per_m2 && <p className="money mt-1 text-ink-2">{eurM2(x.price_per_m2)}</p>}
          <h1 className="mt-3 text-xl font-semibold leading-snug">{headline(x)}</h1>
          {(place || address) && (
            <p className="mt-1 text-ink-2">{[address, place].filter(Boolean).join(", ")}</p>
          )}
          {tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((t) => <Badge key={t.text} tone={t.tone} title={t.title}>{t.text}</Badge>)}
            </div>
          )}

          {keyFacts.length > 0 && (
            <dl className="mt-4 grid grid-cols-3 divide-x divide-rule rounded-sm border border-rule">
              {keyFacts.slice(0, 3).map(([k, v]) => (
                <div key={k} className="px-2 py-2.5 text-center">
                  <dt className="text-xs text-ink-2">{k}</dt>
                  <dd className="money mt-0.5 font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          )}

          {x.link && (
            <a className={`btn mt-4 h-12 w-full text-base ${x.active ? "btn-solid" : ""}`} href={x.link} target="_blank" rel="noopener noreferrer">
              {x.active && (
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
                  <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z" />
                </svg>
              )}
              {cta}
            </a>
          )}
          <p className="mt-1.5 text-center text-xs text-ink-3">Numărul și mesajele sunt pe pagina anunțului de pe 999.md.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <SaveButton id={x.id} withLabel className="w-full" />
            <ShareButton title={headline(x)} />
          </div>

          {/* Only when the API trusts the comparison: no junk prices, no daily rents. */}
          {x.price_per_m2 && x.zone_avg_price_m2 && x.discount_pct !== null && x.offer_type !== "De închiriat pe zi" && (
            <section className="mt-5 border-t border-rule pt-4">
              <h2 className="sr-only">Prețul față de zonă</h2>
              <PriceMeter discountPct={x.discount_pct} large />
              <div className="mt-4">
                <ZoneComparison ppm={x.price_per_m2} avg={x.zone_avg_price_m2} group={groupLabel(x)} />
              </div>
            </section>
          )}
        </aside>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)] lg:items-start">
        <div className="min-w-0 space-y-5">
          <section className="panel p-4 sm:p-5">
            <h2 className="text-lg">Istoricul prețului</h2>
            {steps.length > 1 ? (
              <div className="mt-4"><PriceHistoryChart steps={steps} end={end} suffix={suffix} /></div>
            ) : (
              <p className="mt-2 text-ink-2">
                Prețul nu s-a schimbat{x.first_seen ? ` de când l-am văzut prima dată, pe ${shortDate(x.first_seen)}` : ""}.
              </p>
            )}
            {history.length > 0 && (
              <table className="mt-4 w-full text-sm">
                <thead><tr className="border-b border-rule text-left text-ink-2"><th className="py-2 font-medium">Data</th><th className="py-2 text-right font-medium">De la</th><th className="py-2 text-right font-medium">La</th><th className="py-2 text-right font-medium">Diferență</th></tr></thead>
                <tbody>
                  {[...history].reverse().map((h) => {
                    const d = h.new_price - h.old_price;
                    return (
                      <tr key={`${h.date}-${h.old_price}`} className="border-b border-rule last:border-b-0">
                        <td className="py-2">{shortDate(h.date)}</td>
                        <td className="money py-2 text-right">{eur(h.old_price)}</td>
                        <td className="money py-2 text-right">{eur(h.new_price)}</td>
                        <td className={`money py-2 text-right font-semibold ${d < 0 ? "text-accent" : ""}`}>{d < 0 ? "−" : "+"}{eur(Math.abs(d))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {reposts.length > 0 && (
            <section className="panel p-4 sm:p-5">
              <h2 className="text-lg">Publicat de mai multe ori</h2>
              <p className="mt-2 text-ink-2">
                Prima dată pe {shortDate(x.first_seen)}, apoi republicat {reposts.length === 1 ? "o dată" : `de ${reposts.length} ori`}. Prețul inițial: {eur(initial)}{suffix}.
              </p>
              <ol className="mt-3 border-l-2 border-rule pl-4 text-sm">
                {reposts.map((r) => (
                  <li key={r.id} className="relative py-1.5 before:absolute before:-left-[1.4rem] before:top-3 before:size-2 before:rounded-full before:bg-ink-3">
                    {shortDate(r.first_date)}, <span className="money">{eur(r.price)}{suffix}</span>
                    {r.link && <>, <a className="underline" href={r.link} target="_blank" rel="noopener noreferrer">anunțul de atunci</a></>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-5">
          <section className="panel p-4 sm:p-5">
            <h2 className="text-lg">Detalii</h2>
            <dl className="mt-2 text-[0.95rem]">
              {facts.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-3 border-b border-rule py-2 last:border-b-0">
                  <dt className="text-ink-2">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          {x.lat !== null && x.lon !== null && (
            <section className="panel p-4 sm:p-5">
              <h2 className="text-lg">Pe hartă</h2>
              <div className="mt-3 overflow-hidden rounded-sm"><MiniMap lat={x.lat} lon={x.lon} /></div>
              <p className="mt-1.5 text-xs text-ink-3">Punctul pus de autorul anunțului pe 999.md.</p>
            </section>
          )}
        </div>
      </div>

      {similar.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl sm:text-2xl">Asemănătoare{x.zone ? ` în ${x.zone}` : ""}</h2>
          <p className="mb-4 mt-1 text-sm text-ink-2">Aceeași zonă și număr de camere, preț cu cel mult 15% diferit.</p>
          <CardGrid>{similar.map((s) => <ListingCard key={s.id} item={s} />)}</CardGrid>
        </section>
      )}

      {x.link && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-rule bg-sheet px-4 py-2.5 shadow-[0_-4px_16px_rgb(0_0_0/0.06)] lg:hidden">
          <p className="money min-w-0 flex-1 truncate">
            <span className="text-lg font-bold">{eur(x.price)}</span>
            {suffix && <span className="text-sm text-ink-2">{suffix}</span>}
          </p>
          <a className={`btn h-11 ${x.active ? "btn-solid" : ""}`} href={x.link} target="_blank" rel="noopener noreferrer">
            {x.active ? "Telefon pe 999.md" : "Vezi pe 999.md"}
          </a>
        </div>
      )}
    </main>
  );
}
