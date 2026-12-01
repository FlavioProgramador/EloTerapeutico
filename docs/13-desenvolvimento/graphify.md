# Grafo de conhecimento do código (graphify)

O [graphify](https://github.com/safishamsi/graphify) gera um grafo navegável do código do backend e do frontend: módulos, classes, funções, chamadas e importações, agrupados em comunidades. Agentes de IA (Claude Code, Codex, Gemini) e pessoas usam o grafo para localizar código antes de abrir arquivos.

O grafo é **local**: `graphify-out/` está no `.gitignore` e cada pessoa gera o próprio. A extração usa somente AST, sem enviar código a provedores de LLM e sem custo.

## Instalação

```powershell
uv tool install graphifyy
```

Sem `uv`, use `pip install graphifyy`. O comando `graphify` precisa estar no `PATH`, porque os hooks em `.claude/settings.json` o chamam pelo nome.

## Gerar e atualizar o grafo

Na raiz do repositório:

```powershell
graphify extract . --code-only
graphify cluster-only .
```

Depois de alterar código:

```powershell
graphify update .
```

Saídas em `graphify-out/`:

| Arquivo | Uso |
| --- | --- |
| `graph.json` | Grafo completo consultado pelos comandos abaixo |
| `GRAPH_REPORT.md` | Nós centrais, conexões inesperadas, ciclos de importação e comunidades |
| `graph.html` | Visualização interativa (agregada por comunidade acima de 5 000 nós) |

## Consultas úteis

```powershell
graphify query "como o tenant ativo é resolvido na autenticação"
graphify explain "ensure_request_organization"
graphify path "ClinicalPatientMixin" "OrganizationMembership"
graphify affected "can_access_patient"
graphify god-nodes --top 15
```

`graphify affected` lista quem depende de um símbolo e ajuda a dimensionar o impacto de uma mudança.

## Integração com agentes

- `CLAUDE.md` importa o `AGENTS.md` e orienta o Claude Code a consultar o grafo antes de buscas amplas.
- `.claude/settings.json` registra hooks `PreToolUse` que apenas sugerem o uso do grafo. Eles nunca bloqueiam uma ferramenta e não fazem nada quando `graphify-out/graph.json` não existe.
- O grafo não substitui a leitura do código antes de editar: ele só reduz onde procurar.

## Privacidade

O grafo contém apenas nomes de símbolos e caminhos de arquivos do repositório. Não gere grafos a partir de exports, dumps de banco, anexos ou qualquer pasta com dados de pacientes.

[Voltar ao índice](README.md)
