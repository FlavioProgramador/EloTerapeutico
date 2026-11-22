# Plano de revisão de permissões por papel

A auditoria de 19/11/2026 encontrou papéis administrativos lendo o prontuário, embora a matriz de capacidades negasse esse acesso: as views checavam o vínculo com o paciente, mas não a capacidade do papel. Este plano verifica se o mesmo padrão existe nos outros módulos.

## Fonte da verdade

A matriz fica em `backend/apps/organizations/permissions/capabilities.py` (`ROLE_CAPABILITIES`). As funções `has_capability` e `require_capability` são o único jeito aceito de consultá-la. Esconder um botão no frontend não conta como autorização.

| Capacidade | Proprietário | Administrador | Terapeuta | Recepção | Financeiro | Somente leitura |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| `patients.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `patients.create` / `update` | ✓ | ✓ | ✓ | ✓ | | |
| `patients.archive` | ✓ | ✓ | | | | |
| `scheduling.view` | ✓ | ✓ | ✓ | ✓ | | ✓ |
| `scheduling.manage` | ✓ | ✓ | ✓ | ✓ | | |
| `records.view` / `create` / `update` / `export` | ✓ | ✓ | ✓ | | | |
| `records.view_confidential` | ✓ | | | | | |
| `finances.view` / `manage` | ✓ | ✓ | ✓ | | ✓ | |
| `documents.view` | ✓ | ✓ | ✓ | | | ✓ |
| `documents.manage` | ✓ | ✓ | ✓ | | | |
| `forms.view` | ✓ | ✓ | ✓ | | | ✓ |
| `forms.manage` | ✓ | ✓ | ✓ | | | |
| `communications.view` | ✓ | ✓ | ✓ | ✓ | | ✓ |
| `communications.manage` | ✓ | ✓ | ✓ | ✓ | | |
| `reports.view` | ✓ | ✓ | ✓ | | ✓ | ✓ |
| `reports.export` | ✓ | ✓ | ✓ | | ✓ | |
| `organization.manage_billing` | ✓ | ✓ | | | | |

## Situação atual (levantamento automático)

Contagem de referências a cada capacidade fora de testes e da própria matriz:

| Situação | Capacidades |
| --- | --- |
| **Nunca checadas** | `organization.manage_billing`, `organization.transfer_ownership`, `records.create`, `records.update`, `records.export`, `records.view_confidential` |
| Checadas em um único ponto | `forms.view`, `organization.update`, `patients.archive`, `patients.create`, `reports.view`, `scheduling.manage` |

| Módulo | Arquivos de view | Checam capacidade | Observação |
| --- | ---: | ---: | --- |
| `records` | 8 | via `clinical_record_access_q` | Leitura corrigida na auditoria; escrita, exportação e confidencialidade usam permissões Django globais, não o papel na organização |
| `billing` | 9 | 0 | Todas as views exigem só `IsAuthenticated`; `organization.manage_billing` nunca é aplicada |
| `scheduling` | 17 | 2 | Permissão central em `api/v1/permissions/scheduling.py`; conferir se todas as views a herdam |
| `finances` | 3 | 1 | Permissão central em `api/v1/permissions/finances.py` |
| `documents`, `forms`, `communications`, `reports` | 22 | 9 | Permissões centrais por módulo; conferir cobertura endpoint a endpoint |
| `users` | 3 | 0 | Endpoints da própria conta; não dependem de papel |

## Hipóteses a confirmar, por prioridade

1. **Cobrança (alta).** Qualquer membro autenticado pode criar checkout, trocar ou cancelar assinatura? A matriz reserva isso a proprietário e administrador.
2. **Escrita no prontuário (alta).** `records.create`, `update` e `export` não são checados. Hoje a leitura bloqueia papéis administrativos antes da escrita, mas a proteção é indireta: qualquer view nova que não chame `get_patient` fica aberta.
3. **Evoluções confidenciais (alta).** O administrador não tem `records.view_confidential` na matriz, mas o acesso é decidido por permissão Django global (`has_explicit_records_permission`), que ignora a organização.
4. **Agenda (média).** Financeiro não tem `scheduling.view`; confirmar que não lista agenda nem dados de sessão.
5. **Documentos e formulários (média).** A recepção não tem `documents.view` nem `forms.view`; confirmar que não abre documentos clínicos gerados nem respostas de formulários.
6. **Relatórios (média).** A recepção não tem `reports.view`; os relatórios agregam dados financeiros e clínicos.
7. **Comunicações (baixa).** Somente leitura tem `communications.view`; confirmar que não vê conteúdo de mensagens com dados clínicos.

## Método

1. **Inventário de rotas.** Um teste percorre `get_resolver().url_patterns` e gera a lista de endpoints com método HTTP e a capacidade esperada, declarada num mapa versionado (`ENDPOINT_CAPABILITIES`). Rota sem entrada no mapa faz o teste falhar, então endpoints novos não entram sem decisão explícita.
2. **Matriz de testes.** Um teste parametrizado por papel × endpoint cria uma organização com dados fictícios e verifica: papel com a capacidade → 2xx; papel sem ela → 403; usuário de outra organização → 404. O teste de `test_clinical_capability_gate.py` é o modelo.
3. **Correção por módulo.** Cada lacuna vira uma permissão DRF que chama `require_capability`, aplicada na classe base do módulo, nunca view a view.
4. **Frontend.** Depois do backend, o menu e as ações passam a ler as capacidades devolvidas pela API (`organization.capabilities`) em vez de comparar nomes de papel. É só usabilidade; a garantia continua no backend.

## Fases

| Fase | Escopo | Entrega |
| --- | --- | --- |
| 1 | Inventário de rotas e mapa `ENDPOINT_CAPABILITIES` | Teste que falha para rota sem capacidade declarada |
| 2 | Cobrança e prontuário (hipóteses 1 a 3) | Correções com testes por papel |
| 3 | Agenda, documentos, formulários e relatórios (4 a 6) | Correções com testes por papel |
| 4 | Comunicações e frontend orientado a capacidades | Menus e ações coerentes com a matriz |

Cada fase é um PR separado, com a matriz de testes da fase passando no CI.

[Voltar ao índice](../README.md)
