# 07 — API

A API principal usa o prefixo `/api/v1/` e é documentada automaticamente por drf-spectacular.

- schema: `/api/schema/`;
- Swagger UI: `/api/docs/`;
- ReDoc: `/api/redoc/`;
- health check: `/api/health/`.

Schema, Swagger e ReDoc só existem com `API_DOCS_ENABLED=True` (padrão em desenvolvimento e testes). Em produção a variável é forçada para `False` e as três rotas respondem 404, para não publicar o mapa completo da API.

## Guias

- [Autenticação](autenticacao.md)
- [Autorização](autorizacao.md)
- [Erros](erros.md)
- [Scheduling](endpoints/scheduling.md)
- [Financeiro](endpoints/finances.md)
- [Billing](endpoints/billing.md)
