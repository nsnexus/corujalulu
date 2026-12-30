import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { BRAND } from "@/lib/catalog";
import MobileStickyBar from "@/components/MobileStickyBar";
import MetaPixel from "@/components/MetaPixel";

const baloo = localFont({
  src: "./fonts/baloo2-latin.woff2",
  variable: "--font-baloo",
  weight: "400 800",
  display: "swap",
});

const nunito = localFont({
  src: "./fonts/nunito-latin.woff2",
  variable: "--font-nunito",
  weight: "200 1000",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: {
    default: `${BRAND.name} — Livro infantil personalizado com IA & Narração Real`,
    template: `%s | ${BRAND.name}`,
  },
  description:
    "Transforme seu filho no herói de um livro ilustrado mágico com a Coruja Lulu. História e ilustrações exclusivas a partir da foto da criança, com narração em voz humanizada. Veja a prévia 100% grátis!",
  openGraph: {
    images: ["/images/hero.webp"],
    locale: "pt_BR",
    type: "website",
    title: `${BRAND.name} — Livros infantis personalizados`,
    description: "Crie em 2 minutos um livro onde seu filho é o herói, com ilustrações lindas e narração com voz de conto de fadas.",
  },
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🦉</text></svg>",
  },
};

export const viewport: Viewport = {
  themeColor: "#6b2cf5",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${baloo.variable} ${nunito.variable}`}>
      <body className="min-h-screen font-sans antialiased bg-cream text-ink pb-14 sm:pb-0">
        <MetaPixel />
        {children}
        <MobileStickyBar />
      </body>
    </html>
  );
}
