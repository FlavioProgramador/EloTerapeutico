interface Exit {
  href: string;
  label: string;
}

/** Caminho de saída de cada área e a alternativa para quando ele é a página que falhou. */
const EXITS = {
  site: [
    { href: "/", label: "Ir para o início" },
    { href: "/login", label: "Entrar na conta" },
  ],
  dashboard: [
    { href: "/dashboard", label: "Voltar para a visão geral" },
    { href: "/suporte", label: "Falar com o suporte" },
  ],
  portal: [
    { href: "/portal", label: "Voltar para a entrada do portal" },
    { href: "/", label: "Ir para o início" },
  ],
} as const satisfies Record<string, readonly [Exit, Exit]>;

export type FallbackArea = keyof typeof EXITS;

/** Saída da tela de erro. `failedAt` é o caminho com a busca (`/dashboard?view=reports`). */
export function exitFor(area: FallbackArea, failedAt: string): Exit {
  const [usual, alternative] = EXITS[area];
  return failedAt === usual.href ? alternative : usual;
}
