# Diagnóstico do sistema — 23/11/2026

Leitura do código da branch `claude/project-audit-graphify-6de8b2`, módulo por módulo, conferida contra a documentação e a [auditoria de 19/11](AUDITORIA_2026-11-19.md). Nenhum dado real foi usado.

## Resumo

A base técnica é boa: isolamento por organização, sessões revogáveis em cookies HttpOnly, campos clínicos criptografados, auditoria e cerca de 700 testes de backend. O que falta para o produto ficar completo está em três frentes: segurança de conta, operação de produção e recursos que o terapeuta espera.

## Corrigido nesta rodada

| Item | Onde |
| --- | --- |
| Editar evolução bloqueada respondia 200 sem salvar | `records/api/views/legacy_views.py` |
| Schema, Swagger e ReDoc públicos em produção | `config/urls.py`, `API_DOCS_ENABLED` |
| Reset de senha revelava contas pelo tempo de resposta | `users/tasks.py` (Celery) |
| Containers como root; imagem do frontend com dependências de desenvolvimento | `backend/Dockerfile`, `frontend/Dockerfile` |
| `react-dom` em versão diferente do `react` | `frontend/package.json` |
| `middleware.ts` na convenção antiga do Next | `frontend/src/proxy.ts` |
| Validação de CPF procurava em todas as clínicas (bloqueava e revelava CPF de outra clínica) | `patients/services/cpf.py` |
| Importação CSV criava pacientes sem organização (erro 500 em produção; os testes não pegavam porque o `conftest.py` preenche a organização) | `patients/services/imports.py` |
| Testes E2E presos ao layout antigo de login e cadastro | `frontend/e2e/` |
| Telemedicina respondia 503 sem dizer por quê; a agenda agora explica o motivo e bloqueia convites (`GET scheduling/telemedicine/availability/`) | `scheduling/services/telemedicine_rooms.py` |
| Erro de hidratação no botão de tema das telas de acesso; `dark:` do Tailwind passou a seguir o tema do app | `features/auth/components/auth-shell.tsx`, `globals.css` |

## Etapa "segurança de conta" (concluída)

- verificação em duas etapas com app autenticador e códigos de recuperação, inclusive no login com Google/Microsoft;
- confirmação de e-mail no cadastro por senha, com aviso e reenvio no painel;
- logins conectados (ver e desconectar Google/Microsoft, sem perder o último jeito de entrar);
- autoatendimento LGPD: baixar os dados da conta e pedir exclusão (fila no Django Admin).

## Estado por módulo

| Módulo | Situação | O que falta |
| --- | --- | --- |
| Autenticação | Funciona | Credenciais OAuth reais; tornar a 2FA obrigatória por política da organização |
| Organizações e equipe | Funciona | Passar pacientes de profissional desligado; revisão de permissões dos módulos restantes |
| Pacientes | Funciona | Anonimização/exclusão a pedido do titular; consentimento formal |
| Agenda e telemedicina | Funciona | Agendamento online público, Google Calendar, lista de espera |
| Prontuário | Funciona | IA, modelos SOAP/DAP/BIRP, política de retenção; ClamAV configurado |
| Documentos | Funciona | Assinatura com validade jurídica (gov.br/ICP-Brasil), versionamento |
| Formulários | Funciona | Área do paciente; escalas com pontuação |
| Financeiro | Funciona | PIX/link de pagamento gerado pelo sistema, recibo em PDF, NFS-e |
| Assinatura (billing) | Depende de configuração | Cartão, pró-rata, teste no sandbox do Asaas |
| Comunicações | E-mail ativo; WhatsApp (API oficial da Meta) e SMS (Twilio) prontos, sem credenciais | Credenciais e templates aprovados do WhatsApp; push; resumo diário |
| Painel e relatórios | Funciona | Comparação com período anterior, PDF, dados do agendamento online |
| Configurações, auditoria, LGPD | Parcial | Retenção automática, alerta de falha da auditoria |

## Segurança ainda aberta

- **Alta:** variáveis de produção (`BFF_PROXY_SECRET`, `BFF_CLIENT_IP_HEADER`, ClamAV, Azure privado, backups); retenção e descarte.
- **Média:** CSP com `'unsafe-inline'`; auditoria que falha em silêncio.
- **Baixa:** `requirements.txt` da raiz obsoleto; avisos de ESLint; componentes acima de 1.000 linhas.

Quadro completo em [riscos residuais](../08-seguranca/riscos-residuais.md).

## IA

Já existem a chave `CLINICAL_AI_ENABLED`, o recurso de plano `has_ai` e o cartão "Resumo com IA" desligado no prontuário. A IA escreve rascunhos que o terapeuta revisa; não diagnostica, não prescreve, não classifica risco e não fala com o paciente sozinha.

1. **Administrativa (sem dado clínico):** rascunho de mensagens, resumo do mês nos relatórios, preenchimento de documentos, busca por frase convertida nos filtros existentes.
2. **Assistência ao registro (supervisionada):** organizar a anotação em evolução, resumo antes da sessão, resumo de anamnese e formulários.
3. **Ditado:** o terapeuta dita a evolução depois da sessão; a sessão não é gravada.

Como construir: app `apps/ai` chamado só pelo backend com o SDK oficial `anthropic`; saída estruturada validada; streaming; cache das instruções fixas; minimização (sem CPF, telefone, endereço; nome trocado por "Paciente"); permissão `ai.use`, cota e registro de uso sem conteúdo; aceite explícito antes de salvar. Modelo inicial sugerido: Claude Opus 5.5 (`claude-opus-5-5`, US$ 4 / US$ 20 por milhão de tokens de entrada/saída), com troca para modelos mais baratos decidida por avaliação. LGPD: informar transferência internacional, contrato de tratamento de dados com a Anthropic e retenção zero quando a conta for elegível.

## Ordem sugerida

1. Pronto para produção: configurar ClamAV, Azure privado, IP real atrás do BFF, backups e credenciais Google/Microsoft; testar o Asaas no sandbox.
2. ~~Segurança de conta~~ (concluída em 23/11).
3. Credenciais do WhatsApp (a integração já existe) e cobrança PIX/link com recibo.
4. IA, fase 1.
5. Agendamento online público e Google Calendar.
6. Área do paciente e IA, fase 2.
7. Assinatura digital e NFS-e.

[Voltar ao índice](../README.md)
