# Animações e rolagem (GSAP, Lenis e React Bits)

O frontend tem três ferramentas de movimento. Use-as quando o movimento ajudar a entender a interface — orientar o olhar, mostrar relação entre elementos, dar retorno a uma ação. Em telas clínicas (prontuário, agenda, financeiro) prefira transições curtas ou nenhuma.

| Ferramenta | Pacote | Para quê | Onde fica |
| --- | --- | --- | --- |
| GSAP | `gsap`, `@gsap/react` | Timelines e animações ligadas à rolagem (`ScrollTrigger`) | `src/lib/motion/gsap.ts` |
| Lenis | `lenis` | Rolagem suave em páginas de conteúdo | `src/components/motion/smooth-scroll.tsx` |
| React Bits | código copiado via CLI do shadcn | Efeitos de texto, fundos, botões e componentes animados | `src/components/react-bits/` |

O `framer-motion` continua disponível para microinterações de componentes (abrir/fechar, presença). GSAP é para sequências e efeitos de rolagem; evite misturar os dois no mesmo elemento.

## GSAP

Importe sempre de `@/lib/motion/gsap`, que registra os plugins uma vez:

```tsx
"use client";
import { useRef } from "react";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";

export function Destaque() {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".item", { autoAlpha: 0, y: 16, stagger: 0.08 });
      });
      return () => mm.revert();
    },
    { scope: ref },
  );
  return <div ref={ref}>…</div>;
}
```

- `useGSAP` limpa as animações no unmount; não use `useEffect` com GSAP.
- Envolva animações em `gsap.matchMedia()` com `MOTION_OK` para respeitar `prefers-reduced-motion`.
- Para o caso comum de "aparecer ao rolar", use `<Reveal>` de `@/components/motion/reveal`.

## Lenis

`<SmoothScroll>` envolve a landing (`src/app/page.tsx`) e sincroniza o Lenis com o `ScrollTrigger`. Ele não roda quando o sistema pede movimento reduzido e mantém a rolagem nativa no toque.

Não aplique no dashboard: as telas têm painéis com rolagem própria, modais e formulários longos. Se um elemento rolável dentro de uma página com Lenis travar, adicione `data-lenis-prevent` a ele.

## React Bits

O React Bits não é um pacote npm: cada componente é copiado para o projeto e passa a ser código nosso, revisado e versionado como qualquer outro. O registro está configurado em `components.json`.

Para adicionar um componente (variante TypeScript + Tailwind):

```powershell
npx shadcn@3.5.0 add @react-bits/BlurText-TS-TW --path src/components/react-bits
```

Os nomes seguem o padrão `<Componente>-TS-TW`; o catálogo está em reactbits.dev. Antes de usar um componente:

1. leia o código copiado e as dependências que ele instalou;
2. confirme que ele respeita `prefers-reduced-motion` (o `SplitText` já respeita);
3. ajuste cores para os tokens do tema em vez de valores fixos;
4. evite fundos em WebGL/canvas em telas de uso contínuo — pesam em notebooks simples.

Já instalados: `SplitText` (`src/components/react-bits/SplitText.tsx`) e `<Reveal>` (`src/components/motion/reveal.tsx`). A landing atual não usa nenhum dos dois: as animações dela são escritas direto com GSAP em cada seção.

## Landing

A landing fica em `src/features/landing/`. Tudo dela é escopado pela classe `.lp`:

- `styles/landing.css` define a paleta (`--lp-paper`, `--lp-ink`, `--lp-night`, `--lp-accent` etc.) e todas as classes, sempre com prefixo `lp-`. Não depende do tema do app, então o modo escuro do dashboard não muda a landing.
- `fonts.ts` carrega Inter Tight (texto) e Instrument Serif itálica (palavras de destaque) com `next/font`, só nesta página.
- Regra de conteúdo: a landing só afirma o que o produto faz. Nada de depoimentos, números de clientes ou selos inventados. O teste `landing tem paleta própria e só afirma o que o produto faz` em `frontend-security-regression.test.mjs` cobre isso.

| Seção | Arquivo (`components/`) | Movimento |
| --- | --- | --- |
| Navegação | `nav.tsx` | Vira pílula ao rolar, some ao descer e volta ao subir. Menu em tela cheia no celular, com Esc e foco devolvido ao botão |
| Hero | `hero.tsx` | Entrada do título por linha, cartões presos à foto flutuando e paralaxe leve |
| Faixa de módulos | `marquee.tsx` | Loop horizontal que acelera com a velocidade da rolagem |
| Manifesto | `manifesto.tsx` | Palavras do texto se acendem conforme a rolagem (`scrub`) |
| Sigilo | `privacy.tsx` | Troca de papel (terapeuta, recepção, financeiro) mostra o que cada um enxerga; sem animação de rolagem |
| Módulos | `modules.tsx` | Lista em abas (setas do teclado) e palco que troca a tela. No celular, o palco fica fixo no alto enquanto a lista rola |
| Processo | `growth.tsx` | Árvore em SVG cresce em quatro etapas presas à rolagem. No desktop a seção fica fixa; no celular ela rola normalmente e a árvore cresce enquanto passa pela tela |
| Por dentro | `gallery.tsx` | Desktop: seção fixa (`pin`) que corre na horizontal. Celular: rolagem lateral nativa com `scroll-snap`. O contador acompanha os dois |
| Números | `facts.tsx` | Contagem até o número ao aparecer |
| Planos | `plans.tsx` | Só a entrada do título. Os preços vêm de `billing/plans/`, com estados de carregamento e erro; leva à página `/precos`, que compara os planos recurso por recurso |
| Fechamento e rodapé | `closing.tsx` | Paralaxe da foto e entrada da palavra "elo" |

As telas mostradas (agenda, prontuário, cobranças etc.) ficam em `components/mocks.tsx` e usam nomes fictícios.

A foto do hero (`public/landing/hero-couple.webp`) tem 1024 × 576 px e aparece recortada em 4:5. Em telas de alta densidade ela fica um pouco abaixo da nitidez ideal; uma versão com pelo menos 1600 px de largura resolve.

`.lp` usa `overflow-x: clip` em vez de `hidden`: com `hidden` o `position: sticky` deixa de funcionar. Pelo mesmo motivo, no celular `.lp-mod-grid` vira `flex` em vez de `grid` (num grid de uma coluna o sticky ficaria preso à própria linha).

[Voltar ao índice](README.md)
