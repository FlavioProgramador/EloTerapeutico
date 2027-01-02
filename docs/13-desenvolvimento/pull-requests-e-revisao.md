# Pull Requests e revisão

## Descrição mínima

- problema e contexto;
- solução e limites;
- módulos/rotas/models alterados;
- migrations;
- riscos de autorização, dados e compatibilidade;
- testes executados com comandos;
- screenshots quando a interface muda;
- rollback;
- documentação atualizada.

## Revisão backend

- queryset filtra por proprietário;
- object permission existe;
- serializer não aceita owner/role arbitrário;
- transações e locks são adequados;
- constraints preservam integridade;
- erros não vazam dados;
- logs e auditoria são mínimos;
- downloads/exports revalidam acesso;
- migrations são seguras.

## Revisão frontend

- estados loading/error/empty/success;
- validação acessível;
- dados não são inventados;
- autorização não depende da interface;
- tokens/segredos não aparecem em console;
- URL e caching estão corretos;
- responsividade e teclado;
- lint, typecheck e build.

## Revisão segurança

- ameaça e abuso considerados;
- testes negativos/IDOR;
- uploads e URLs externas;
- redaction;
- dependências;
- segredo/configuração;
- LGPD e minimização.

## Aprovação

Não aprove apenas porque os testes passaram. Verifique a regra, dados, contrato e operação.

## Proteção da `main`

O GitHub só aceita o merge com estas verificações aprovadas, inclusive para quem administra o repositório:

- Backend checks with PostgreSQL;
- Lint, type check, test and build;
- Audit Python dependencies e Audit npm dependencies;
- Build and scan backend image e Build and scan frontend image;
- Analyze python e Analyze javascript-typescript.

São as que rodam em todo PR. As demais (E2E, contrato da API, documentação, cobrança) têm filtro de arquivos: exigi-las travaria os PRs em que não rodam, então confira-as antes do merge. Também não é possível apagar a `main` nem reescrever o histórico dela. Ao renomear um desses jobs, atualize a regra em Settings > Branches, ou nenhum PR poderá entrar.

[Voltar](README.md)
