import Link from "next/link";
import { localize } from "../lib/i18n";
import { getT } from "../lib/i18n/server";
import Logo from "./Logo";
import { FB_PAGE_URL, TELEGRAM_BOT, TELEGRAM_CHANNEL } from "../lib/links";

export default async function Footer() {
  const { lang, t } = await getT();
  const l = (p: string) => localize(lang, p);
  return (
    <footer className="mt-16 border-t border-rule bg-sheet">
      <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-8 text-[15px] text-ink-2 sm:px-6 md:grid-cols-[2fr_1fr_1fr]">
        <div className="max-w-md">
          <p className="flex items-center gap-2 font-serif text-lg font-bold text-tei"><Logo size={30} />RentRadar</p>
          <p className="mt-1">{t.footer.about}</p>
        </div>
        <ul className="space-y-1">
          <li><Link className="hover:text-ink" href={l("/cauta?tip=chirie")}>{t.services.rent}</Link></li>
          <li><Link className="hover:text-ink" href={l("/cauta?tip=vanzare&proprietate=apartament")}>{t.services.sale}</Link></li>
          <li><Link className="hover:text-ink" href={l("/cauta?tip=vanzare&proprietate=case")}>{t.services.houses}</Link></li>
          <li><Link className="hover:text-ink" href={l("/cauta?tip=zi")}>{t.services.daily}</Link></li>
          <li><Link className="hover:text-ink" href={l("/oferte")}>{t.nav.offers}</Link></li>
          <li><Link className="hover:text-ink" href={l("/statistici")}>{t.nav.stats}</Link></li>
          <li><a className="hover:text-ink" href={TELEGRAM_CHANNEL}>{t.footer.channel}</a></li>
          <li><a className="hover:text-ink" href={TELEGRAM_BOT}>{t.footer.bot}</a></li>
          <li><a className="hover:text-ink" href={FB_PAGE_URL} rel="noopener">{t.footer.facebook}</a></li>
        </ul>
        <div className="space-y-1">
          <p>{t.footer.updated}</p>
          <p className="text-ink-3">{t.footer.method}</p>
          <p><Link className="hover:text-ink" href={l("/confidentialitate")}>{t.footer.privacy}</Link></p>
        </div>
      </div>
    </footer>
  );
}
