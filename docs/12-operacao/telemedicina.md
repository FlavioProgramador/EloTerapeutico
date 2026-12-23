# Operação da telemedicina

O projeto utiliza a seção `12-operacao`, preservando a numeração existente do portal técnico.

## Variáveis

```text
TELEMEDICINE_ENABLED=False
TELEMEDICINE_PROVIDER=livekit
LIVEKIT_URL=
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
TELEMEDICINE_REQUIRE_E2EE=True
TELEMEDICINE_JOIN_BEFORE_MINUTES=15
TELEMEDICINE_JOIN_AFTER_MINUTES=30
TELEMEDICINE_PROVIDER_TOKEN_TTL_SECONDS=300
TELEMEDICINE_EMPTY_ROOM_TIMEOUT_SECONDS=300
TELEMEDICINE_MAX_PARTICIPANTS=2
TELEMEDICINE_MAINTENANCE_INTERVAL_SECONDS=300
```

A aplicação inicia normalmente com o módulo desligado. Quando ativado sem configuração completa, o Django system check retorna erro e a API falha de forma segura.

## Por que aparece "Atendimento online indisponível"

A rota `GET /api/v1/scheduling/telemedicine/availability/` diz se o recurso pode ser usado e o motivo quando não pode. A agenda mostra o aviso e bloqueia convites e entrada na sala; as ações da sala respondem com a mesma explicação.

| Motivo (`reason`) | Causa | Como resolver |
| --- | --- | --- |
| `server_disabled` | `TELEMEDICINE_ENABLED` não está `True` | ativar no `.env` do backend e reiniciar |
| `provider_not_configured` | falta `LIVEKIT_URL`, `LIVEKIT_API_KEY` ou `LIVEKIT_API_SECRET` | configurar o LiveKit (abaixo) |
| `organization_disabled` | o consultório não ligou o recurso | Configurações › Atendimento › atendimento online |
| `plan` | o plano não inclui telemedicina | trocar para um plano com `has_telemedicine` |

## Desenvolvimento local

Duas opções:

1. **LiveKit Cloud (projeto gratuito):** criar um projeto em cloud.livekit.io e copiar URL (`wss://…livekit.cloud`), API key e API secret para o `backend/.env`. Pôr a mesma `LIVEKIT_URL` no ambiente do frontend (`.env.local` ou launch config) para a CSP liberar a conexão.
2. **Servidor local:** baixar o `livekit-server` (github.com/livekit/livekit/releases) e rodar `livekit-server --dev`. Em modo dev ele usa `LIVEKIT_URL=ws://localhost:7880`, `LIVEKIT_API_KEY=devkey` e `LIVEKIT_API_SECRET=secret`. Serve só para testes na própria máquina.

Nos dois casos: `TELEMEDICINE_ENABLED=True`, reiniciar backend e frontend, e ligar o atendimento online em Configurações › Atendimento.

Outros cuidados locais:

- `FRONTEND_URL` do backend precisa apontar para a porta em que o frontend roda; é com ela que o backend monta o link do convite, o link de redefinição de senha, o de confirmação de e-mail e o retorno do login social;
- a sala só abre perto do horário do atendimento. Para testar fora do horário, crie uma sessão online que comece em poucos minutos;
- se o navegador bloquear câmera e microfone, a sala abre mesmo assim, com um aviso. A pessoa pode liberar o acesso e ligar os dispositivos pela barra de controles.

## Configuração em staging

1. Criar projeto separado no LiveKit Cloud.
2. Obter URL WSS, API key e API secret.
3. Registrar os segredos no cofre do ambiente, nunca no Git.
4. Configurar `LIVEKIT_URL` também no processo de build do frontend para gerar a CSP correta.
5. Configurar o webhook para:

```text
https://staging.example/api/v1/scheduling/integrations/livekit/webhook/
```

6. Executar migrations.
7. Reiniciar backend, frontend, Celery worker e Celery Beat.
8. Executar `python manage.py check`.
9. Habilitar telemedicina na organização de teste.
10. Executar smoke test com dois navegadores.
11. Somente depois definir `TELEMEDICINE_ENABLED=True` no ambiente comercial.

## Processos necessários

- backend Django;
- frontend Next.js;
- PostgreSQL;
- Redis;
- Celery worker `default`;
- Celery Beat;
- serviço LiveKit acessível por WSS.

A tarefa `apps.scheduling.tasks.expire_stale_telemedicine_rooms` deve aparecer no Beat.

## Comunicações operacionais

O sistema não cria convite público silenciosamente. O primeiro envio depende de ação explícita do profissional no painel.

Depois desse primeiro envio:

- o convite é colocado na fila persistente de Comunicações;
- um lembrete é agendado para duas horas antes, quando o horário ainda estiver no futuro;
- reagendamento cancela mensagens pendentes, revoga o convite anterior e cria novo convite no mesmo canal;
- cancelamento ou mudança para presencial revogam o acesso e enfileiram aviso administrativo;
- falhas de automação são registradas sem incluir link, paciente ou conteúdo clínico.

Para diagnosticar a fila, verificar `Communication.status`, `scheduled_at`, `next_retry_at` e o worker `communications`. O link do convite está dentro do corpo criptografado e não deve ser copiado para logs ou tickets.

## Monitoramento

A visão autenticada abaixo retorna apenas contadores agregados do tenant atual:

```text
GET /api/v1/scheduling/telemedicine/operational-metrics/
```

A janela padrão é de 24 horas e inclui:

- salas por status e total de falhas (`rooms.failed`): salas com falha não resolvida ao
  criar a sala no provedor. A sala continua no status em que estava, então a falha não
  aparece em `by_status`. O contador diminui quando uma nova entrada consegue criar a
  sala; se está alto ou subindo, verificar o LiveKit;
- participantes ativos, entradas e conexões abortadas;
- convites criados, usados e ativos;
- webhooks recebidos e erros de processamento.

Monitorar também:

- erros do provider;
- webhooks rejeitados antes da persistência;
- salas presas em `waiting` ou `in_progress`;
- atraso do Celery Beat;
- consumo de minutos e transferência do LiveKit no console do provedor;
- falhas de câmera, microfone e E2EE reportadas pelo frontend.

Não usar room name, convite, paciente, e-mail, appointment ID ou identidade de participante como label de alta cardinalidade.

## Diagnóstico

### Módulo indisponível

Verificar:

- `TELEMEDICINE_ENABLED`;
- credenciais LiveKit;
- entitlement do plano;
- `allow_telemedicine` da organização;
- status da assinatura;
- system checks.

### Paciente não entra

Verificar:

- convite ativo e não expirado;
- janela de entrada;
- consentimento;
- status e modalidade da consulta;
- relógio e timezone;
- bloqueios de câmera/microfone no navegador.

### Profissional não entra

Verificar:

- organização ativa selecionada;
- membership e capability;
- profissional responsável;
- assinatura do proprietário da organização;
- sala não cancelada ou finalizada.

### Convite ou lembrete não enviado

Verificar:

- canal ativo e configurado;
- entitlement e limite mensal de Comunicações;
- endereço do paciente;
- worker `communications`;
- comunicação em estado `scheduled`, `queued` ou `failed`;
- se o reagendamento cancelou corretamente a mensagem anterior.

### Webhook não processa

Verificar URL, secret, header `Authorization`, relógio, reachability e eventos duplicados. O payload bruto não deve ser incluído em tickets ou logs de suporte.

## Contingência

Em indisponibilidade do provedor:

- não fazer fallback para chamada sem E2EE;
- informar indisponibilidade de forma genérica;
- usar o canal alternativo definido pela organização;
- reagendar ou encaminhar para atendimento presencial quando adequado;
- registrar apenas o incidente operacional necessário.

Uma queda do provedor não encerra a sala. A falha ao criá-la fica em `failure_code`
(`provider_room_create_failed`, visível no admin), o convite continua válido e, quando o
serviço voltar, basta tentar entrar de novo dentro da janela. Salas canceladas,
finalizadas, expiradas ou marcadas como não comparecimento não são recriadas.

## Rollback

1. definir `TELEMEDICINE_ENABLED=False`;
2. manter migrations e dados históricos;
3. reiniciar serviços;
4. revogar convites ativos se necessário;
5. confirmar que consultas e demais módulos continuam operando;
6. não executar migration destrutiva durante incidente.

## Horários de entrada e "Paciente não compareceu"

- A sala abre `TELEMEDICINE_JOIN_BEFORE_MINUTES` (15) antes do horário. Antes disso o
  painel mostra "Abre às 08:45" e o botão Iniciar fica desativado.
- O paciente entra pela primeira vez até `TELEMEDICINE_LATE_ENTRY_MINUTES` (15) depois
  do horário marcado. Quem já entrou e caiu pode voltar até
  `TELEMEDICINE_JOIN_AFTER_MINUTES` (30) depois do fim; o profissional também.
- Sala vazia não encerra a consulta: o LiveKit a fecha após
  `TELEMEDICINE_EMPTY_ROOM_TIMEOUT_SECONDS`, e a próxima entrada a recria. Se o paciente
  entrou e ninguém clicou em encerrar, ela aparece como "Aguardando participante" até o
  fim da janela e então vira "Finalizada".
- Passado o prazo sem o paciente, a sala vira **"Paciente não compareceu"**
  (`no_show`), os convites são revogados e a sala no provedor é fechada. Isso acontece
  na tarefa periódica `expire_stale_telemedicine_rooms` (a cada
  `TELEMEDICINE_MAINTENANCE_INTERVAL_SECONDS`), ao abrir o painel de telemedicina e
  em qualquer tentativa de entrar.
- Se a criação da sala falhou no provedor e isso não se resolveu dentro do prazo do
  paciente, a sala **não** vira "Paciente não compareceu": ele pode ter tentado entrar.
  O prazo do paciente não aumenta, o profissional ainda pode entrar até o fim da janela, e
  a sala termina como "Expirada".
- A consulta na agenda **não** vira falta sozinha: o painel oferece "Marcar falta",
  porque falta pode gerar cobrança e é decisão do profissional.
- Na sala, compartilhar tela, chat e gravação continuam desligados por política
  (`ROOM_FEATURES` em `telemedicine-session.tsx`, verificado em
  `telemedicine-security.test.mjs`).
