import EmptyState from "./components/EmptyState";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <EmptyState title="Pagina nu există" action={{ href: "/", label: "Prima pagină" }}>
        Linkul e greșit sau pagina a fost mutată.
      </EmptyState>
    </main>
  );
}
