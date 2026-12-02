import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Badge from "../../components/Badge";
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

  return (
    <main className="mx-auto max-w-7xl px-4 pb-10 pt-5 sm:px-6">
      <Link href={x.zone ? zoneSearchHref(x.zone, x.city) : "/cauta"} className="text-sm text-ink-2 hover:text-ink">
        ← {x.zone ? `Anunțuri în ${x.zone}` : "Înapoi la căutare"}
      </Link>

      <div className="mt-3 grid gap-8 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Gallery images={x.images} alt={headline(x)} />
        </div>

        <div>
          <h1 className="text-3xl sm:text-[2.1rem]">{headline(x)}</h1>
          <p className="mt-1 text-ink-2">{[x.zone, x.city !== x.zone ? x.city : null].filter(Boolean).join(", ")}</p>

          <div className="mt-5 border-t-2 border-rule-strong pt-4">
            <p className="money">
              <span className={`text-4xl font-semibold ${x.active ? "" : "text-ink-2"}`}>{eur(x.price)}</span>
              {suffix && <span className="text-lg text-ink-2">{suffix}</span>}
            </p>
            {!isRent && x.price_per_m2 && <p className="money mt-0.5 text-ink-2">{eurM2(x.price_per_m2)}</p>}
            {tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {tags.map((t) => <Badge key={t.text} tone={t.tone} title={t.title}>{t.text}</Badge>)}
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {x.link && (
              <a className="btn btn-solid" href={x.link} target="_blank" rel="noopener noreferrer">Vezi pe 999.md</a>
            )}
            <span className="btn btn-ghost p-0"><SaveButton id={x.id} withLabel className="h-full px-3" /></span>
            <ShareButton title={headline(x)} />
          </div>

          {/* Only when the API trusts the comparison: no junk prices, no daily rents. */}
          {x.price_per_m2 && x.zone_avg_price_m2 && x.discount_pct !== null && x.offer_type !== "De închiriat pe zi" && (
            <section className="mt-7">
              <h2 className="section-head text-lg">Față de zonă</h2>
              <div className="mt-3">
                <ZoneComparison ppm={x.price_per_m2} avg={x.zone_avg_price_m2} group={groupLabel(x)} />
              </div>
            </section>
          )}
        </div>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-10">
          <section>
            <h2 className="section-head text-xl">Istoricul prețului</h2>
            {steps.length > 1 ? (
              <div className="mt-4"><PriceHistoryChart steps={steps} end={end} suffix={suffix} /></div>
            ) : (
              <p className="mt-3 text-ink-2">
                Prețul nu s-a schimbat{x.first_seen ? ` de când l-am văzut prima dată, pe ${shortDate(x.first_seen)}` : ""}.
              </p>
            )}
            {history.length > 0 && (
              <table className="mt-4 w-full text-sm">
                <thead><tr className="border-b border-rule text-left text-ink-2"><th className="py-1.5 font-normal">Data</th><th className="py-1.5 text-right font-normal">De la</th><th className="py-1.5 text-right font-normal">La</th><th className="py-1.5 text-right font-normal">Diferență</th></tr></thead>
                <tbody>
                  {[...history].reverse().map((h) => {
                    const d = h.new_price - h.old_price;
                    return (
                      <tr key={`${h.date}-${h.old_price}`} className="border-b border-rule">
                        <td className="py-1.5">{shortDate(h.date)}</td>
                        <td className="money py-1.5 text-right">{eur(h.old_price)}</td>
                        <td className="money py-1.5 text-right">{eur(h.new_price)}</td>
                        <td className={`money py-1.5 text-right ${d < 0 ? "text-accent" : ""}`}>{d < 0 ? "−" : "+"}{eur(Math.abs(d))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {reposts.length > 0 && (
            <section>
              <h2 className="section-head text-xl">Același apartament, publicat de mai multe ori</h2>
              <p className="mt-3 text-ink-2">
                Publicat prima dată pe {shortDate(x.first_seen)}; reapărut {reposts.length === 1 ? "o dată" : `de ${reposts.length} ori`}; preț inițial {eur(initial)}{suffix}.
              </p>
              <ol className="mt-3 border-l border-rule pl-4 text-sm">
                {reposts.map((r) => (
                  <li key={r.id} className="relative py-1.5 before:absolute before:-left-[1.3rem] before:top-3 before:size-2 before:rounded-full before:bg-ink-3">
                    {shortDate(r.first_date)} · <span className="money">{eur(r.price)}{suffix}</span>
                    {r.link && <> · <a className="underline" href={r.link} target="_blank" rel="noopener noreferrer">anunțul de atunci</a></>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-10">
          <section>
            <h2 className="section-head text-xl">Detalii</h2>
            <dl className="mt-2 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[9.5rem_1fr] gap-3 border-b border-rule py-2">
                  <dt className="text-ink-2">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          {x.lat !== null && x.lon !== null && (
            <section>
              <h2 className="section-head text-xl">Pe hartă</h2>
              <div className="mt-3"><MiniMap lat={x.lat} lon={x.lon} /></div>
              <p className="mt-1 text-xs text-ink-3">Punctul pus de autorul anunțului pe 999.md.</p>
            </section>
          )}
        </div>
      </div>

      {similar.length > 0 && (
        <section className="mt-12">
          <h2 className="section-head text-xl">Asemănătoare{x.zone ? ` în ${x.zone}` : ""}</h2>
          <p className="mt-1 text-sm text-ink-2">Aceeași zonă, ofertă și număr de camere, preț cu cel mult 15% diferit.</p>
          <div className="mt-2">{similar.map((s) => <ListingCard key={s.id} item={s} />)}</div>
        </section>
      )}
    </main>
  );
}
