# Escopo atual

## Fronteira do sistema

O backend expõe a API sob `/api/v1/`, além de health checks (`/health/live/`, `/health/ready/`, `/health/queue/` e `/api/health/`) e da administração Django. O schema OpenAPI, o Swagger e o ReDoc não são publicados em produção.

O navegador fala com o Next.js, que funciona como BFF: `/api/auth/*` cuida da sessão da equipe, `/api/portal/*` da sessão do paciente e `/api/backend/*` repassa as demais chamadas ao Django. O endereço do backend usado pelo servidor Next vem de `BACKEND_API_URL`. Webhooks de provedores e o calendário `.ics` são chamados direto no Django.

O frontend reúne as páginas públicas, a autenticação, o checkout, o onboarding, o painel da equipe, o agendamento online (`/agendar/<slug>`) e o portal do paciente (`/portal`).

## Domínios instalados

`core`, `users`, `organizations`, `patients`, `records`, `scheduling`, `finances`, `documents`, `reports`, `forms`, `billing`, `communications`, `assistant`, `support`, `audit` e `analytics`.

Implementação relacionada: `backend/config/settings/base.py`. O app `organizations` é registrado pelos settings de cada ambiente (`development.py`, `test.py` e `production.py`).

## Isolamento atual

A organização (`apps.organizations`) é o tenant. Pacientes, agenda, prontuário, financeiro, documentos, formulários, comunicações e auditoria guardam a organização, e cada pessoa acessa a clínica por um vínculo (`OrganizationMembership`) com um destes papéis: proprietário, administrador, terapeuta, recepcionista, financeiro ou somente leitura. O que cada papel pode fazer fica em `backend/apps/organizations/permissions/`.

A organização ativa vem do cabeçalho `X-Organization-ID` e é conferida com o vínculo da pessoa; sem o cabeçalho, vale a organização padrão ou a única que ela tiver. Em produção, as rotas autenticadas dos módulos recusam requisições sem organização ativa. As rotas públicas, como o agendamento online, o portal do paciente, os links enviados e os webhooks, não usam esse contexto: a clínica vem do endereço da página, do token ou da chave do link.

Limites conhecidos:

- os testes entre clínicas cobrem a maior parte das rotas `api/v1`, mas não as públicas nem as escritas que citam outra clínica só no corpo ([limitação 1](limitacoes.md)); esses casos, caches e integrações externas dependem de revisão;
- no Django Admin, o superusuário vê todas as organizações, por isso esse acesso deve ser restrito;
- o isolamento é lógico, por coluna, e não por banco ou schema separado ([ADR](../16-decisoes-arquiteturais/ADR-multi-tenancy.md)).

## Fora do escopo desta documentação

- aconselhamento jurídico definitivo;
- validação de conformidade profissional para todas as especialidades;
- garantias de disponibilidade ou segurança sem o ambiente de produção;
- descrição de funções planejadas que não possuam implementação verificável.

[Voltar](README.md)
