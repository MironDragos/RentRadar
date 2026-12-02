import Link from "next/link";

export default function EmptyState({ title, children, action }: {
  title: string; children?: React.ReactNode; action?: { href: string; label: string };
}) {
  return (
    <div className="panel px-4 py-12 text-center">
      <p className="text-xl font-bold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-ink-2">{children}</div>}
      {action && <Link href={action.href} className="btn btn-ghost mt-5">{action.label}</Link>}
    </div>
  );
}
