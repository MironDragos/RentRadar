"use client";

import Link from "next/link";
import { useT } from "../lib/i18n/client";

/** Page links that keep every other URL param; `pagina` is left out on page 1. */
export default function Pagination({ page, total, pageSize, path, params }: {
  page: number; total: number; pageSize: number; path: string; params: Record<string, string>;
}) {
  const { t } = useT();
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(params);
    if (p > 1) q.set("pagina", String(p));
    else q.delete("pagina");
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  const shown = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages])]
    .filter((p) => p >= 1 && p <= pages)
    .sort((a, b) => a - b);

  const cell = "inline-flex min-h-9 min-w-9 items-center justify-center rounded-sm px-2";
  return (
    <nav aria-label={t.common.pages} className="mt-8 flex flex-wrap items-center gap-1 text-sm">
      {page > 1 && <Link className={`${cell} hover:bg-sheet`} href={href(page - 1)} rel="prev">{t.common.prev}</Link>}
      {shown.map((p, i) => (
        <span key={p} className="contents">
          {i > 0 && p - shown[i - 1]! > 1 && <span className="px-1 text-ink-3">…</span>}
          {p === page ? (
            <span aria-current="page" className={`${cell} bg-tei text-white`}>{p}</span>
          ) : (
            <Link className={`${cell} hover:bg-sheet`} href={href(p)}>{p}</Link>
          )}
        </span>
      ))}
      {page < pages && <Link className={`${cell} hover:bg-sheet`} href={href(page + 1)} rel="next">{t.common.next}</Link>}
    </nav>
  );
}
