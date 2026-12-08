# Health checks

## Endpoints

| Rota | Para quê | Respostas |
|---|---|---|
| `GET /health/live/` | Liveness: o processo web responde. Não toca em banco nem Redis. | `200 {"status":"ok"}` |
| `GET /health/ready/` | Readiness: banco e Redis (e storage, com `HEALTH_CHECK_STORAGE=True`). Usado pelo Docker Compose. | `200` com `checks`; `503` se algum falhar |
| `GET /api/health/` | Legado: só o banco. | `200` com `status=ok` ou `degraded` |
| `GET /health/queue/` | Fila de envios: o processador está dando conta do que venceu. Para monitores externos. | `200 {"status":"ok","oldest_pending_minutes":N}`; `503` com `delayed` ou `error` |

Todas são públicas e não devolvem dados de organização, paciente ou conteúdo.

## Fila de envios (`/health/queue/`)

Não existe heartbeat próprio do processador. O endpoint mede o efeito dele, com o mesmo critério que o processador usa para pegar trabalho:

- mensagem na fila (sem retentativa futura) ou agendada com horário vencido, há mais de `COMMUNICATIONS_HEALTH_MAX_DELAY_MINUTES` (padrão 15) → `delayed`;
- mensagem presa em processamento além de `COMMUNICATIONS_PROCESSING_TIMEOUT_MINUTES` → `delayed`;
- erro ao consultar o banco → `error`, sem detalhes na resposta (o tipo do erro vai para o log `communications_queue_health_failed`).

Isso detecta o processador parado, travado ou sem vazão. Retentativas agendadas para o futuro e mensagens expiradas não contam.

`/health/queue/` **não** entra no readiness de propósito: uma fila atrasada não deve tirar a API do ar. Aponte para ele um monitor externo (UptimeRobot, Better Stack, Azure Monitor etc.) que alerte quando responder 503 por alguns minutos seguidos.

## Limitações

Nenhum endpoint valida Azure Blob (salvo com `HEALTH_CHECK_STORAGE`), Asaas, SMTP, espaço em disco ou migrations pendentes.

Não adicione dependências externas lentas ao liveness. Separe:

- **liveness:** processo responde;
- **readiness:** banco/cache/storage essenciais;
- **startup:** migrations e inicialização;
- **synthetic:** fluxo completo fora do endpoint de health.

Erros de aplicação podem ir ao Sentry quando `SENTRY_DSN` está configurada; veja [Logs e monitoramento](logs.md).

[Voltar](README.md)
