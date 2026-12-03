import EmptyState from "../../components/EmptyState";
import { localize } from "../../lib/i18n";
import { getT } from "../../lib/i18n/server";

export default async function ListingNotFound() {
  const { lang, t } = await getT();
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <EmptyState title={t.listing.notFound} action={{ href: localize(lang, "/cauta"), label: t.search.emptyAction }}>
        {t.listing.notFoundBody}
      </EmptyState>
    </main>
  );
}
