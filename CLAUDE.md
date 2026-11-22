@AGENTS.md

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

O grafo é local (`graphify-out/` está no `.gitignore`). Para gerá-lo ou atualizá-lo, sem custo de LLM:

- primeira vez: `graphify extract . --code-only` e depois `graphify cluster-only .`;
- após mudanças de código: `graphify update .`.

Instalação da ferramenta: `uv tool install graphifyy` (ou `pip install graphifyy`). Guia: [docs/13-desenvolvimento/graphify.md](docs/13-desenvolvimento/graphify.md).

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- The graph never replaces reading the code before editing it (see AGENTS.md); it only narrows where to look.
