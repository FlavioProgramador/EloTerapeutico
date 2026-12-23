# Landing page do Elo Terapêutico

A página inicial utiliza componentes independentes dentro de `frontend/src/features/landing` e mantém a identidade visual do produto em verde-petróleo, creme e verde-sálvia.

## Estrutura atual

- `landing-page.tsx`: composição e ordem das seções;
- `components/nav.tsx`: navegação e menu do celular;
- `components/hero.tsx`: abertura;
- `components/marquee.tsx`: faixa com os módulos;
- `components/manifesto.tsx`: para quem é o Elo;
- `components/privacy.tsx`: o que cada papel enxerga no prontuário;
- `components/modules.tsx`: módulos do produto;
- `components/growth.tsx`: etapas do processo;
- `components/gallery.tsx`: telas demonstrativas, com `components/mocks.tsx`;
- `components/facts.tsx`: fatos do produto;
- `components/plans.tsx`: planos vindos de `billing/plans/`;
- `components/patients.tsx` e `components/patient-sheet.tsx`: orientação para pacientes;
- `components/closing.tsx`: chamada final e rodapé;
- `modules/` e `pricing/`: páginas de cada módulo e de preços;
- `styles/`: CSS da landing, dos módulos e dos preços.

## Decisões visuais

- O hero mantém a composição aprovada: texto forte à esquerda, imagem acolhedora à direita e cartão flutuante.
- As seções posteriores evitam a repetição de grades de cards.
- Mockups são construídos com componentes da interface e identificados como demonstrativos.
- Timeline, mapas de conexão, comparação visual, órbitas e sobreposições criam ritmos diferentes sem quebrar o design system.
- Não são utilizados depoimentos, clientes, percentuais ou resultados sem fonte real.
- Não são anunciadas funcionalidades que não existem no projeto.

## Acessibilidade e desempenho

- Navegação por teclado e foco visível.
- Estrutura semântica de cabeçalho, seções, navegação e rodapé.
- Abas com papéis e atributos ARIA.
- FAQ com elementos nativos acessíveis.
- Animações respeitam `prefers-reduced-motion`.
- Nenhuma dependência nova foi adicionada.

## Validação

No diretório `frontend`, execute:

```bash
npm ci
npm run lint
npx tsc --noEmit
npm run build
```

Revise também o comportamento em larguras de 320 px, 768 px, 1280 px e 1920 px, além do menu móvel, das abas e do FAQ.
