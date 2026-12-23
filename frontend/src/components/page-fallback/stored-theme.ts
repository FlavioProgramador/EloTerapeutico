export type ScreenTheme = "light" | "dark";

/**
 * Tema a usar onde o ThemeProvider não existe (tela de erro global). Segue as
 * regras dele: a escolha salva vale, "system" consulta o aparelho e, sem
 * escolha, o padrão é o escuro.
 */
export function resolveStoredTheme(stored: string | null, prefersDark: boolean): ScreenTheme {
  if (stored === "light") return "light";
  if (stored === "system") return prefersDark ? "dark" : "light";
  return "dark";
}
