import type { Metadata } from "next";
import { IBM_Plex_Mono, Instrument_Serif, Inter_Tight } from "next/font/google";

import { Providers } from "@/providers/providers";
import "@livekit/components-styles";
import "./globals.css";
import "./orange-theme.css";
import "./legacy-typography.css";

// Mesma família da landing: Inter Tight no texto, Instrument Serif itálica só em
// destaques curtos e IBM Plex Mono em números alinhados.
const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-ui",
  weight: ["400", "500", "600", "700"],
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  variable: "--font-accent",
  weight: "400",
  style: "italic",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-code",
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Elo Terapêutico – Prontuário Eletrônico & Gestão de Clínicas",
  description:
    "Plataforma de alta performance para psicólogos e terapeutas. Gestão de pacientes, prontuários criptografados em conformidade com a LGPD, agenda e controle financeiro completo.",
  keywords: [
    "psicologia",
    "terapia",
    "prontuário eletrônico",
    "gestão clínica",
    "LGPD",
    "agenda terapêutica",
  ],
  authors: [{ name: "Elo Terapêutico" }],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${interTight.variable} ${instrumentSerif.variable} ${ibmPlexMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body
        className="flex min-h-full flex-col font-sans"
        suppressHydrationWarning
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
