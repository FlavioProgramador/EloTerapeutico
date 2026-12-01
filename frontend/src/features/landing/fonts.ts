import { Instrument_Serif, Inter_Tight } from "next/font/google";

/** Grotesca da landing: títulos gigantes e texto corrido. */
export const landingSans = Inter_Tight({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--lp-font-sans",
  display: "swap",
});

/** Serifada itálica usada só em palavras de destaque ("tempo.", "atende."). */
export const landingSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--lp-font-serif",
  display: "swap",
});
