import Link from "next/link";

export default function Footer() {
  return (
    <footer className="mt-12 border-t border-rule bg-sheet">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 text-sm text-ink-2 sm:px-6 md:grid-cols-[2fr_1fr_1fr]">
        <div className="max-w-md">
          <p className="text-lg font-bold text-ink">RentRadar</p>
          <p className="mt-1">
            Toate apartamentele și casele de pe 999.md, citite în fiecare noapte. Anunțurile republicate sunt
            unite într-unul singur, iar fiecare schimbare de preț rămâne în istoric.
          </p>
        </div>
        <ul className="space-y-1">
          <li><Link className="hover:text-ink" href="/cauta?tip=chirie">Chirii în Chișinău</Link></li>
          <li><Link className="hover:text-ink" href="/cauta?tip=vanzare">Apartamente de vânzare</Link></li>
          <li><Link className="hover:text-ink" href="/cauta?proprietate=case">Case</Link></li>
          <li><Link className="hover:text-ink" href="/statistici">Statistici de piață</Link></li>
          <li><Link className="hover:text-ink" href="/salvate">Anunțuri salvate</Link></li>
        </ul>
        <div className="space-y-1">
          <p>Sursa: <a className="underline hover:text-ink" href="https://999.md" rel="noopener">999.md</a></p>
          <p>Actualizat zilnic, după ora 07:00.</p>
          <p className="text-ink-3">Trendurile dinaintea lui decembrie 2026 sunt estimate din istoricul anunțurilor.</p>
        </div>
      </div>
    </footer>
  );
}
