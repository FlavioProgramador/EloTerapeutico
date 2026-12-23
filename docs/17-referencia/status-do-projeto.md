# Status do projeto

## Revisão documentada

- **commit-base:** `75827a2dbfe7d4f86f0865f05d9a5a8f660e0f78`;
- **data da análise:** 23/07/2026;
- **branch analisada:** `main`;
- **estado:** desenvolvimento ativo e pré-produção;
- **deploy em produção:** não comprovado pelo repositório.

Em 23/12/2026, foram conferidos de novo com a `main`, com revisão das mudanças até o commit `e35ad571`: isolamento por organização, agendamento público, portal do paciente, Lia, Mercado Pago, WhatsApp Cloud, SMS e ClamAV. No commit `0369ce29`, foram cruzados com o código as versões das dependências, as variáveis de ambiente, os prefixos da API as descrições de sessão e de isolamento por clínica e as regras principais dos módulos. O restante segue a revisão de 23/07/2026.

## Síntese

O projeto possui backend e frontend funcionais, migrations, testes, Docker Compose, PostgreSQL, Redis, Celery, quatro workers especializados, Celery Beat, integrações configuráveis, Billing com Asaas, agendamento público, portal do paciente e a assistente de IA Lia. A base funcional é ampla, mas não deve ser considerada pronta para armazenar dados clínicos reais sem infraestrutura, operação e validações de produção.

A autenticação utiliza o Next.js como BFF: access e refresh tokens ficam em cookies `HttpOnly`, métodos mutáveis usam proteção CSRF e o Django permanece responsável pela autorização. A produção configura autenticação tenant-aware e exige organização ativa.

O domínio `apps.organizations` implementa organização, memberships, papéis, convites, onboarding, configurações e perfil profissional. Testes automáticos tentam ler os dados de uma clínica a partir de outra nas rotas `api/v1` e escrever nas que têm um id dela no caminho. Rotas públicas, escritas que citam outra clínica só no corpo, caches e integrações externas ainda dependem de revisão por módulo.

A telemedicina possui implementação de áudio e vídeo com LiveKit, convites, consentimento, E2EE, webhooks e manutenção de salas. Ela continua indisponível por padrão e depende de credenciais, HTTPS/WSS, webhook público protegido e validação em staging.

## Estado resumido

| Área | Situação | Observação |
| --- | --- | --- |
| Autenticação | ✅ / ⚠️ | Implementada; produção exige secrets, HTTPS, CSP, monitoramento e revisão contínua |
| Organizações | 🟡 | Isolamento por organização implementado e testado na maior parte das rotas `api/v1`; rotas públicas, caches e integrações ainda dependem de revisão |
| Pacientes | 🟡 | Cadastro e lifecycle presentes, com organização obrigatória; ampliar E2E |
| Prontuário | 🟡 / ⚠️ | Fluxos amplos; retenção, storage privado, ClamAV ativo e operação clínica ainda pendentes |
| Agenda | 🟡 | Consultas, recorrências, bloqueios e pacotes presentes; séries novas respeitam o expediente; validar concorrência sob carga e o fuso da clínica |
| Telemedicina | 🟠 / ⚠️ | LiveKit implementado; depende de configuração e staging |
| Financeiro clínico | 🟡 | Fluxos internos presentes; o pagamento online depende da conta Mercado Pago de cada clínica (🟠) |
| Documentos | 🟠 / ⚠️ | Geração e hash presentes; produção exige storage privado e política de retenção |
| Formulários | 🟡 | Construtor, envio por link e respostas presentes; versionamento exige revisão |
| Comunicações | 🟠 | Fila Celery e canais internos presentes; WhatsApp Cloud e SMS dependem de credenciais e validação |
| Relatórios | 🟡 | Agregações presentes; cobertura e métricas precisam ser ampliadas |
| Billing SaaS | 🟠 | Asaas, checkout, webhooks e reconciliação presentes; credenciais e staging pendentes |
| Auditoria | 🟡 | Trilha sanitizada presente; revisar retenção e cobertura fora da ORM |
| Administração | ✅ / ⚠️ | Django Unfold presente; permissões operacionais precisam ser revisadas |
| Agendamento público | 🟡 | Página `/agendar/<slug>` com pedido e confirmação manual ou automática; sem CAPTCHA e sem validação com pacientes reais |
| Portal do paciente | 🟡 | Implementado em `/portal`; depende do canal de e-mail da clínica e não tem E2E |
| Lia (assistente de IA) | 🟠 | Implementada; desligada até configurar provedor e chave; sem diagnóstico nem decisão clínica |

## Infraestrutura atual

O Compose local contém:

- `db`;
- `redis`;
- `backend`;
- `frontend`;
- `celery-worker-default`;
- `celery-worker-exports`;
- `celery-worker-uploads`;
- `celery-worker-communications`;
- `celery-beat`.

O Compose usa `runserver`, `next dev` e volumes de código, portanto representa desenvolvimento e validação local. Produção deve usar imagens imutáveis, Gunicorn, `next start`, serviços gerenciados ou protegidos, secrets, HTTPS, storage privado, backup e observabilidade.

## Integrações

| Integração | Situação |
| --- | --- |
| Asaas | implementação presente; requer credenciais, webhook e staging |
| Mercado Pago | implementação presente; requer a conta de cada clínica e validação com credenciais de teste |
| LiveKit | implementação presente; desativada por padrão |
| Azure Blob | configurável; infraestrutura implantada não é comprovada |
| SMTP/SendGrid | configurável; desenvolvimento usa console |
| WhatsApp manual | implementado por link e confirmação humana |
| WhatsApp Cloud API (Meta) | envio implementado; sem comprovação de uso real; o status de entrega não volta |
| SMS (Twilio) | envio implementado; sem comprovação de uso real; o status de entrega não volta |
| ClamAV | integração presente; sem um ClamAV acessível, os anexos clínicos ficam em quarentena |
| Provedor de IA da Lia | integração presente; desligada por padrão |

## Requisitos antes de dados reais

- HTTPS, domínio e proxy confiável;
- secrets fortes e distintos;
- PostgreSQL e Redis protegidos;
- storage privado persistente;
- backup e restauração testados;
- monitoramento, alertas e runbooks;
- validação das integrações em staging;
- teste de isolamento com múltiplas organizações;
- revisão de permissões do Admin;
- política de retenção e descarte;
- avaliação jurídica, LGPD e contratos com operadores externos.

## Referências

- [Matriz de módulos](matriz-de-modulos.md)
- [Matriz de integrações](matriz-de-integracoes.md)
- [Matriz de containers](matriz-de-containers.md)
- [Inventário tecnológico](inventario-tecnologico.md)
- [Auditoria do backlog](auditoria-backlog.md)
- [Limitações conhecidas](../01-visao-geral/limitacoes.md)

## Critério de atualização

Este arquivo deve ser revisto quando houver mudança relevante em arquitetura, módulos, segurança, dependências, containers, integrações, ambiente de produção ou modelo de propriedade dos dados.

[Voltar](README.md)
