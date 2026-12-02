/** Responsive grid for listing tiles: one per row on phones, up to four on wide screens. */
export default function CardGrid({ children, narrow = false, className = "" }: {
  children: React.ReactNode; narrow?: boolean; className?: string;
}) {
  const cols = narrow ? "sm:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
  return <div className={`grid grid-cols-1 gap-x-4 gap-y-8 sm:gap-x-5 ${cols} ${className}`}>{children}</div>;
}
