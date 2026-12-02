import type { Metadata } from "next";
import { Golos_Text } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import Navbar from "./components/navbar";
import Footer from "./components/footer";

const golos = Golos_Text({
  subsets: ["latin", "latin-ext", "cyrillic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-golos",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://rent-radar-front.vercel.app"),
  title: { default: "RentRadar · prețuri reale la apartamente și case în Moldova", template: "%s · RentRadar" },
  description:
    "Toate anunțurile de apartamente și case de pe 999.md, fără dubluri, cu istoricul prețurilor, scăderi de preț și media pe fiecare zonă.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" className={golos.variable}>
      <body className="min-h-dvh bg-paper text-ink">
        <Suspense fallback={<div className="h-[7.25rem] border-b border-rule bg-sheet md:h-16" />}>
          <Navbar />
        </Suspense>
        {children}
        <Footer />
      </body>
    </html>
  );
}
