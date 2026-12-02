import Link from "next/link";

/** Underlined section tabs driven by one URL param (first tab = no param). */
export default function Tabs({ path, name, current, tabs, keep = {} }: {
  path: string; name: string; current: string; tabs: [string, string][]; keep?: Record<string, string>;
}) {
  return (
    <nav aria-label="Secțiuni" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
      {tabs.map(([v, label], i) => {
        const q = new URLSearchParams(keep);
        if (i > 0) q.set(name, v);
        const s = q.toString();
        const on = current === v;
        return (
          <Link key={v} href={s ? `${path}?${s}` : path} aria-current={on ? "page" : undefined}
            className="chip">
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
