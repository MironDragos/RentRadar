import EmptyState from "../../components/EmptyState";

export default function ListingNotFound() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <EmptyState title="Anunțul nu mai există" action={{ href: "/cauta", label: "Caută alte anunțuri" }}>
        Nu avem un anunț cu acest număr. Poate a fost un link greșit sau anunțul a fost unit cu altul.
      </EmptyState>
    </main>
  );
}
