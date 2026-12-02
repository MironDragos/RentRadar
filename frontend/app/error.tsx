"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 text-center">
      <p className="font-serif text-2xl">Datele nu s-au încărcat</p>
      <p className="mt-2 text-ink-2">Serverul nostru n-a răspuns la timp. De obicei merge din a doua încercare.</p>
      <button type="button" className="btn btn-solid mt-6" onClick={reset}>Încearcă din nou</button>
    </main>
  );
}
