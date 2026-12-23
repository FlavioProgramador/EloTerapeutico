# Arquitetura geral

## Componentes

1. **Navegador:** renderiza a interface Next.js e armazena os tokens usados pela API.
2. **Frontend Next.js:** páginas públicas, autenticação, checkout e dashboard modular.
3. **API Django:** autenticação, autorização, regras de negócio, serialização e auditoria.
4. **PostgreSQL:** dados cadastrais, clínicos, financeiros, billing, jobs e auditoria.
5. **Storage:** arquivos locais no desenvolvimento ou Azure Blob configurável.
6. **Worker:** processa `ClinicalExport` e produz PDFs com WeasyPrint.
7. **Asaas:** clientes, cobranças, assinaturas e eventos de webhook.
8. **SMTP:** envio de redefinição de senha em produção.

```mermaid
flowchart TB
    subgraph Cliente
        B[Navegador]
    end
    subgraph Aplicacao
        N[Next.js]
        D[Django REST API]
        A[Django Admin / Unfold]
        W[Workers Celery e Beat]
    end
    subgraph Dados
        P[(PostgreSQL)]
        R[(Redis)]
        M[(Storage privado)]
    end
    subgraph Externos
        S[Asaas]
        E[SMTP]
    end

    B --> N
    B --> A
    N --> D
    A --> D
    D --> P
    D --> M
    D --> S
    D --> E
    D --> R
    W --> R
    W --> P
    W --> M
```

## Estilo arquitetural

- monorepositório com frontend e backend independentes;
- API REST versionada pelo prefixo `/api/v1/`;
- módulos Django por domínio;
- frontend organizado por páginas, componentes e features;
- serviços/selectors/actions para reduzir lógica nas views;
- integrações externas encapsuladas em serviços;
- processamento assíncrono com Celery e Redis; fluxos como exportações e comunicações guardam o estado no PostgreSQL;
- isolamento por organização (clínica), conferido pelo backend a cada requisição.

## Limites

- o isolamento entre clínicas é lógico, por coluna, e não por banco separado ([Segurança multi-tenant](../08-seguranca/multi-tenancy.md));
- o frontend e a API podem ser implantados separadamente, mas o repositório não prova uma topologia de produção;
- disponibilidade, escalabilidade e recuperação dependem da plataforma escolhida.

Implementação relacionada:

- `backend/config/settings/`
- `backend/config/urls.py`
- `frontend/src/app/`
- `docker-compose.yml`

[Voltar](README.md)
