import type { Metadata } from "next";
import { PT_Sans, PT_Serif } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import Navbar from "./components/navbar";
import Footer from "./components/footer";
import { LangProvider } from "./lib/i18n/client";
import { getT } from "./lib/i18n/server";

const serif = PT_Serif({ subsets: ["latin", "latin-ext", "cyrillic"], weight: ["400", "700"], variable: "--font-pt-serif", display: "swap" });
const sans = PT_Sans({ subsets: ["latin", "latin-ext", "cyrillic"], weight: ["400", "700"], variable: "--font-pt-sans", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://rent-radar-front.vercel.app"),
    title: { default: t.meta.title, template: "%s · RentRadar" },
    description: t.meta.description,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getT();
  return (
    <html lang={lang} className={`${serif.variable} ${sans.variable}`}>
      <body className="flex min-h-dvh flex-col bg-paper text-ink">
        <LangProvider lang={lang}>
          <Suspense fallback={<div className="h-[6.5rem] bg-tei md:h-[58px]" />}>
            <Navbar />
          </Suspense>
          <div className="flex-1">{children}</div>
          <Footer />
        </LangProvider>
      </body>
    </html>
  );
}
