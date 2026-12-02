import type { Metadata } from "next";
import { IBM_Plex_Sans, Newsreader } from "next/font/google";
import "./globals.css";
import Navbar from "./components/navbar";
import Footer from "./components/footer";

const serif = Newsreader({
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600"],
  variable: "--font-newsreader",
  display: "swap",
});

const sans = IBM_Plex_Sans({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-plex",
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
    <html lang="ro" className={`${serif.variable} ${sans.variable}`}>
      <body className="min-h-dvh bg-paper text-ink">
        <Navbar />
        {children}
        <Footer />
      </body>
    </html>
  );
}
