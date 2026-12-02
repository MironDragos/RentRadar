export type BadgeTone = "drop" | "plain" | "rent";

export default function Badge({ tone = "plain", children, title }: { tone?: BadgeTone; children: React.ReactNode; title?: string }) {
  return <span className={`tag tag-${tone}`} title={title}>{children}</span>;
}
