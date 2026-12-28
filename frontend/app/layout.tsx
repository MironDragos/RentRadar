import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import JsonLd from "./components/JsonLd";
import { SITE_NAME, SITE_URL } from "./lib/seo";
import { FB_PAGE_URL, TELEGRAM_BOT, TELEGRAM_CHANNEL } from "./lib/links";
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
    metadataBase: new URL(SITE_URL),
    applicationName: SITE_NAME,
    title: { default: t.meta.title, template: `%s · ${SITE_NAME}` },
    description: t.meta.description,
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = { themeColor: "#285a40" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getT();
  return (
    <html lang={lang} className={`${serif.variable} ${sans.variable}`}>
      <body className="flex min-h-dvh flex-col bg-paper text-ink">
        <JsonLd data={{
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "Organization", "@id": `${SITE_URL}/#org`, name: SITE_NAME, url: SITE_URL, logo: `${SITE_URL}/icon-512.png`, sameAs: [FB_PAGE_URL, TELEGRAM_CHANNEL, TELEGRAM_BOT] },
            { "@type": "WebSite", "@id": `${SITE_URL}/#site`, name: SITE_NAME, url: SITE_URL, inLanguage: ["ro", "ru"], publisher: { "@id": `${SITE_URL}/#org` } },
          ],
        }} />
        <LangProvider lang={lang}>
          <Suspense fallback={<div className="h-[6.5rem] bg-tei md:h-[58px]" />}>
            <Navbar />
          </Suspense>
          <div className="flex-1">{children}</div>
          <Footer />
        </LangProvider>
        <Analytics />
      </body>
    </html>
  );
}
