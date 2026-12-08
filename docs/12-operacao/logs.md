# Logs e monitoramento

## Sinais essenciais

### API

- taxa/latência por rota e status;
- 401, 403, 429, 500 e 502;
- falha de auditoria;
- falha de storage;
- conexões/bloqueios do banco;
- reset de senha sem expor e-mail;
- erros Asaas por operação.

### Worker

- jobs por status;
- idade do job mais antigo;
- duração de processamento;
- retries e jobs presos;
- falhas de PDF/storage;
- ausência de heartbeat.

### Frontend

- erros de build/runtime;
- falhas de API e refresh;
- Web Vitals;
- erro de navegação/checkout;
- release/SHA.

### Infraestrutura

CPU, memória, disco, conexões, cache, storage, egress, certificados e backup.

## Erros no Sentry (opcional)

O backend envia exceções ao Sentry apenas quando `SENTRY_DSN` está configurada (pacote `sentry-sdk`, instalado só pelo `requirements-prod.txt`). Sem a variável, nada é enviado e os erros ficam só nos logs. Código: `backend/apps/core/error_reporting.py`, chamado em `config/settings/production.py`.

O que sai do servidor:

- tipo da exceção, pilha de chamadas **sem variáveis locais**, rota sem query string, id interno do usuário;
- cabeçalhos técnicos (`User-Agent`, `Content-Type`, `Accept`, `Content-Length`, `X-Request-Id`).

O que é removido antes do envio (`scrub_event`):

- corpo da requisição, cookies, query string, `Authorization` e demais cabeçalhos;
- e-mail, nome, IP e username do usuário;
- dados dos breadcrumbs (parâmetros de SQL, por exemplo);
- campos de `extra` e `tags` com nome sensível (senha, token, nome, e-mail, telefone, CPF, anotação, prontuário, evolução, diagnóstico, paciente e similares);
- e-mails, CPFs e números longos dentro das mensagens de erro e de log.

`send_default_pii=False`, `include_local_variables=False` e `max_request_body_size="never"` ficam fixos no código. Rastreamento de desempenho começa desligado (`SENTRY_TRACES_SAMPLE_RATE=0`).

Ao ativar, confira no painel do Sentry os primeiros eventos e, se aparecer algum dado pessoal, desligue removendo a variável e corrija o filtro antes de religar. Configure no projeto do Sentry a retenção mínima e o scrubbing do lado do servidor como segunda barreira.

## Alertas sugeridos

- health degradado;
- 5xx acima do baseline;
- fila pendente crescendo (`GET /health/queue/` respondendo 503);
- webhook falhando/repetindo;
- storage negando escrita;
- backup falhou;
- login anômalo/429 elevado;
- secret/certificado próximo de expirar.

## Privacidade

Use IDs técnicos, correlação e tipo de erro. Não envie corpo de requests clínicos para APM.

[Voltar](README.md)
