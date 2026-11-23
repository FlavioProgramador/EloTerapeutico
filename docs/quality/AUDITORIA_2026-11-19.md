# Auditoria técnica — 19/11/2026

Escopo: backend Django, frontend Next.js (BFF), banco e migrations, segurança, infraestrutura de deploy e CI. Base: commit `2fa666a0`. Nenhum dado real foi usado; todos os testes rodaram com dados sintéticos.

## Resumo

O projeto é maduro para a fase de pré-produção: isolamento por organização consistente, JWT com sessões revogáveis, BFF com cookies `HttpOnly` e double-submit CSRF, campos clínicos criptografados, trilha de auditoria e 646 testes de backend passando. A auditoria encontrou **dois bugs que quebrariam a produção**, **uma falha de autorização no prontuário** e **um problema de rate limit que vira negação de serviço** quando o tráfego passa pelo BFF. Os quatro foram corrigidos.

| # | Severidade | Achado | Situação |
| --- | --- | --- | --- |
| 1 | Crítica | `livekit-api` ausente de `requirements-prod.txt` | Corrigido |
| 2 | Alta | Todo log de produção falha (`TypeError`) | Corrigido |
| 3 | Alta | Financeiro, recepção e somente leitura liam o prontuário | Corrigido |
| 4 | Alta | Rate limit por IP vira limite global atrás do BFF | Corrigido (exige configurar 3 variáveis no deploy) |
| 5 | Média | Papel global `ADMIN` listava evoluções de todos os tenants | Corrigido |
| 6 | Média | Rota de pacientes devolvia ficha completa a papéis administrativos | Corrigido |
| 7 | Média | Worker E2EE do LiveKit divergente da biblioteca; CI do frontend vermelho | Corrigido |
| 8 | Média | BFF bufferiza corpo de requisição sem limite de tamanho | Corrigido |
| 9 | Média | Fallback silencioso do WeasyPrint gera PDF vazio | Corrigido |
| 10 | Baixa | Itens de higiene listados ao final | Pendentes |
| 11 | Alta | Cobrança de pacientes não funcionava pela interface | Corrigido |
| 12 | Média | CI publicava a imagem do backend sem subir com settings de produção | Corrigido |

## Achados detalhados

### 1. Imagem de produção não sobe — `livekit-api` fora do `requirements-prod.txt` (crítica, corrigido)

`config/urls.py` → `apps.scheduling.api.v1.urls` → `api/views/telemedicine.py` → `integrations/telemedicine/factory.py` → `livekit.py` executa `from livekit import api` no carregamento. O `backend/Dockerfile` instala `requirements-prod.txt` por padrão e o workflow `docker-images.yml` publica essa imagem sem smoke test, enquanto o CI instala só `requirements.txt`. Resultado: `ImportError` ao carregar as rotas em produção.

Correção: `livekit-api>=1.2.0,<1.3` adicionado a `requirements-prod.txt`. Recomendação adicional: um passo de CI que rode `python manage.py check` dentro da imagem de produção.

### 2. Logging de produção quebrado (alta, corrigido)

`config/settings/production.py` passava `"processor": "structlog.processors.JSONRenderer"` como **string** ao `ProcessorFormatter`. O `dictConfig` não resolve strings em argumentos, então cada registro gerava `--- Logging error --- TypeError: 'str' object is not callable` e a mensagem era perdida — inclusive os eventos de `django.security`. Reproduzido com `structlog` 24.1.

Correção: fábrica `apps/core/log_formatting.py::json_formatter` com processadores instanciados (nível, logger, timestamp ISO UTC, exceções). Testes em `apps/core/tests/test_log_formatting.py`. `structlog` entrou em `requirements.txt` para que o CI teste o formatter de produção.

### 3. Prontuário acessível a papéis sem `records.view` (alta, corrigido)

A matriz `apps/organizations/permissions/capabilities.py` concede `records.view` apenas a proprietário, administrador e terapeuta. As views clínicas, porém, só chamavam `can_access_patient`, que retorna `True` para `FINANCE` e `VIEWER`. Um membro do financeiro lia anamnese, evoluções, metas, anexos e exportações de todos os pacientes da organização — contrário ao princípio de necessidade da LGPD e às regras de sigilo do prontuário.

Correção:

- `can_access_clinical_record` e `clinical_record_access_q` em `apps/patients/services/access_control.py` exigem a capability clínica além do vínculo com o paciente;
- `ClinicalPatientMixin.get_patient`, `AnamnesisView`, `EvolutionViewSet` e os serializers legados passaram a usá-las;
- nas views clínicas a resposta dentro do próprio tenant continua `403` (contrato existente) e fora dele `404`; a API legada de evoluções (`/records/evolutions/`) simplesmente deixa de listar esses registros.

Testes: `apps/records/tests/test_clinical_capability_gate.py`.

### 4. Rate limit por IP vira limite global atrás do BFF (alta, corrigido)

Todo tráfego do navegador passa pelo Route Handler do Next.js (`src/app/api/...`), que chama o Django pelo servidor e **não repassa o IP do cliente**. Os decorators `ratelimit(key="ip")` do Django usam `REMOTE_ADDR`, ou seja, o IP do servidor Next. Em produção:

| Endpoint | Limite pretendido | Efeito real |
| --- | --- | --- |
| Login | 5/min por IP | 5/min para **toda a plataforma** |
| Cadastro | 10/min | 10/min global |
| Reset de senha | 3/hora | 3/hora global |
| Entrada pública na telemedicina | 10/min | 10 pacientes/min em toda a plataforma |

A auditoria grava o mesmo IP do BFF para todos os eventos.

Correção:

1. BFF: `createBackendHeaders` lê o IP do navegador do cabeçalho definido em `BFF_CLIENT_IP_HEADER` (contado da direita por `BFF_CLIENT_IP_HOPS`) e o envia em `X-Elo-Client-IP` com `X-Elo-Proxy-Token`. Valores desses cabeçalhos vindos do navegador não passam pela allowlist.
2. Django: `client_ip()` em `apps/audit/services/request_context.py` só aceita o IP do BFF quando o token confere com `BFF_PROXY_SECRET` (`secrets.compare_digest`); senão usa o comportamento anterior. Os 7 `ratelimit(key="ip")` passaram a usar `apps.core.ratelimit.client_ip_key`, e a auditoria grava o mesmo IP.

Como o IP é autenticado pelo segredo, a correção vale mesmo que o backend seja acessível fora do BFF. Para ativar em produção: definir `BFF_PROXY_SECRET` (32+ caracteres, igual no backend e no frontend) e `BFF_CLIENT_IP_HEADER` no frontend. Sem essas variáveis o comportamento continua o antigo (limite global). Em produção o Django recusa um `BFF_PROXY_SECRET` fraco ou reaproveitado de outra chave.

Testes: `apps/core/tests/test_client_ip_ratelimit.py` (inclui o login bloqueando só o cliente que excedeu o limite) e `frontend/auth-bff-policy.test.mjs`.

### 5. Papel global `ADMIN` atravessava tenants no `EvolutionViewSet` (média, corrigido)

`GET /api/v1/records/evolutions/` sem `?patient=` retornava `Evolution.objects.all()` (sem filtro de organização) quando `user.role == ADMIN`. Esse papel só é atribuído por `createsuperuser`, então o risco era de contas de plataforma lendo evoluções clínicas de qualquer clínica pela API. O ramo foi removido; a listagem agora segue `clinical_record_access_q`.

### 6. Ficha completa do paciente para papéis administrativos (média, corrigido)

`PatientViewSet` escolhia `AdministrativePatientSerializer` para recepção, financeiro e somente leitura, mas `PatientDashboardViewSet` (a classe realmente registrada nas rotas) sobrescrevia `get_serializer_class` e devolvia `PatientDetailSerializer`, com CPF, CPF do responsável, endereço, data de nascimento e observações. Corrigido para respeitar o serializer administrativo em `list` e `retrieve`.

### 7. Worker E2EE divergente e CI do frontend vermelho (média, corrigido)

O commit `24940955` trocou `new URL("livekit-client/e2ee-worker", import.meta.url)` por uma cópia estática em `public/livekit-client.e2ee.worker.js`. A cópia já era diferente do `livekit-client` 2.20.2 instalado — worker e biblioteca fora de versão podem quebrar a criptografia da chamada. Além disso, o ESLint acusava 4 erros no arquivo minificado e o teste `telemedicine-security` falhava.

Correção: `scripts/sync-livekit-worker.mjs`, executado em `predev` e `prebuild` (e via `npm run sync:livekit-worker`); teste que compara byte a byte o worker servido com o do pacote; arquivo ignorado pelo ESLint.

### 8. BFF sem limite de corpo (média, corrigido)

`src/app/api/backend/[...path]/route.ts` faz `await request.formData()` / `request.arrayBuffer()` sem teto. O double-submit CSRF não impede um cliente não-navegador (ele controla cookie e cabeçalho), então qualquer um pode enviar corpos grandes e esgotar a memória do processo Next. Correção: `src/lib/server/request-body.ts` lê o corpo com teto (1 MiB para JSON, 12 MiB para `multipart/form-data`, configuráveis por `BFF_MAX_BODY_BYTES` e `BFF_MAX_UPLOAD_BYTES`), rejeita cedo pelo `content-length` e conta bytes no stream quando o cabeçalho falta ou mente. Acima do teto a resposta é `413`. O proxy genérico, o login e o cadastro passaram a usar a função; o multipart é repassado byte a byte com o boundary original. Testes em `frontend/bff-body-limit.test.mjs`.

### 9. PDF vazio silencioso quando o WeasyPrint falha (média, corrigido)

`apps/records/api/views/clinical_views.py` substitui o WeasyPrint por uma classe que grava um PDF vazio quando as bibliotecas nativas não carregam. Em produção isso entrega ao terapeuta um prontuário exportado em branco, sem erro. Correção: as quatro cópias do fallback foram unificadas em `apps/core/pdf_engine.py`. O PDF vazio só é gerado com `PDF_ALLOW_DUMMY_FALLBACK=True` (desenvolvimento e testes); produção força `False`, a exportação do prontuário responde `503 PDF_UNAVAILABLE` e os workers marcam a exportação como falha. O smoke test do CI também gera um PDF dentro da imagem. Testes em `apps/core/tests/test_pdf_engine.py`.

### 11. Cobrança de pacientes quebrada na interface (alta, corrigido)

Reproduzido no app local com dados fictícios:

- o botão **Criar cobrança** do modal "Nova cobrança" não tinha ação;
- a lista de sessões a cobrar só trazia sessões *confirmadas*, nunca as *realizadas* (que são as cobradas), e ignorava a organização, então o papel financeiro não via nada;
- a opção "valor da ficha do paciente" usava `"0.00"` fixo, e a listagem de pacientes nem devolvia esse valor;
- os cartões de resumo não atualizavam depois de registrar um pagamento;
- "Editar transação" mostrava "será implementada em breve".

Correções no backend (`value_source`, `payment_link` e `notes` na geração de cobranças; status e escopo da lista de sessões; `session_value` na listagem) e no frontend (modal ligado à API, edição de transações, invalidação dos cartões). Testes em `apps/finances/tests/api/test_appointment_charges.py`.

Assinatura via Asaas: a conta recém-criada aparecia como "assinatura cancelada" quando o gateway falhava ao gerar a primeira cobrança; a mensagem agora explica a falha (`apps/billing/tests/test_entitlement_failed_checkout.py`). O fluxo contra o sandbox do Asaas não foi reproduzido nesta rodada porque o ambiente local de teste não tinha a chave de sandbox configurada.

### 12. Imagem de produção publicada sem smoke test (média, corrigido)

`docker-images.yml` agora constrói a imagem do backend, roda `backend/scripts/smoke_production_image.sh` (`manage.py check --deploy` com `config.settings.production`, geração de um PDF real e um log JSON) e só então publica. Teria pegado os achados 1 e 2.

### 10. Higiene e baixa severidade (pendentes)

- `requirements.txt` da raiz está obsoleto (Django 5.0, `django-cryptography`) e diverge do `backend/requirements.txt`; remover ou apontar para o do backend.
- ~~`react` 19.2.7 e `react-dom` 19.2.4 com versões diferentes~~ — corrigido em 23/11 (ambos 19.2.7).
- `ruff format --check` encontraria 248 arquivos fora do padrão (desconsiderando CRLF); o CI não aplica o formatter.
- ~~`EvolutionViewSet.perform_update` retorna `Response` quando a evolução está bloqueada~~ — corrigido em 23/11 (responde 400; teste em `test_security_legacy_views.py`).
- ~~`PasswordResetRequestView` envia e-mail de forma síncrona~~ — corrigido em 23/11 (tarefa `apps.users.tasks.send_password_reset`).
- CSP com `script-src 'unsafe-inline'`; migrar para nonce quando possível.
- ~~`src/middleware.ts` usa a convenção antiga~~ — corrigido em 23/11 (`src/proxy.ts`).
- ~~Dockerfiles rodam como root~~ — corrigido em 23/11 (usuário `app` no backend; frontend em estágios, imagem final com `npm ci --omit=dev` e usuário `node`).
- 349 avisos de ESLint (principalmente `any` e variáveis não usadas) e componentes acima de 1 000 linhas (`patient-form-drawer.tsx`, `documents-workspace.tsx`, `reports-dashboard.tsx`, `forms-page.tsx`).
- Ciclo de importação em `apps/communications/api/v1/permissions` detectado pelo graphify.

## Pontos fortes observados

- Resolução explícita de tenant (`resolve_request_organization`) com validação de membership e status da organização.
- Comparações de tokens de webhook em tempo constante (`secrets.compare_digest`).
- Campos clínicos com `EncryptedTextField`; checagens de segredos fortes e distintos em produção.
- BFF não expõe tokens ao JavaScript; valida origem, CSRF e bloqueia caminhos de autenticação no proxy genérico.
- Renderização de documentos e evoluções escapa HTML antes de qualquer `dangerouslySetInnerHTML`.
- `SQL Explorer` desligado à força em produção.

## Validação executada

| Verificação | Resultado |
| --- | --- |
| `pytest` backend (SQLite de teste) | 670 passaram (646 existentes + 24 novos) |
| `ruff check` backend | Sem erros |
| `makemigrations --check` | Nenhuma migration pendente |
| `npm run lint` frontend | 0 erros (antes: 4) |
| `npm run typecheck` | Sem erros |
| `npm test` frontend | 89 passaram (antes: 1 falha) |
| `scripts/validate_docs.py` | Documentação válida |

Não foram executados: build de imagens Docker, testes E2E com Playwright e suíte contra PostgreSQL.

## Ferramenta adicionada

O grafo de conhecimento do código (graphify) foi configurado; veja [graphify.md](../13-desenvolvimento/graphify.md).

Plano de revisão de permissões por papel nos demais módulos: [REVISAO_PERMISSOES_PLANO.md](REVISAO_PERMISSOES_PLANO.md).

[Voltar ao índice](../README.md)
