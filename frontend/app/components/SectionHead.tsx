import Link from "next/link";

export default function SectionHead({ title, sub, href, link = "Vezi toate", as: H = "h2" }: {
  title: string; sub?: string; href?: string; link?: string; as?: "h1" | "h2";
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
      <div>
        <H className={H === "h1" ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"}>{title}</H>
        {sub && <p className="mt-1 text-sm text-ink-2">{sub}</p>}
      </div>
      {href && (
        <Link href={href} className="inline-flex items-center gap-1 text-[0.95rem] font-semibold text-brand hover:underline">
          {link} <span aria-hidden="true">→</span>
        </Link>
      )}
    </div>
  );
}
