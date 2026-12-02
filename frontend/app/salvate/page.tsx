import type { Metadata } from "next";
import SavedList from "./SavedList";

export const metadata: Metadata = { title: "Salvate", robots: { index: false } };

export default function SavedPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="text-3xl sm:text-4xl">Anunțuri salvate</h1>
      <p className="mt-2 text-ink-2">Rămân doar în acest browser. Bifează până la 4 ca să le compari.</p>
      <SavedList />
    </main>
  );
}
