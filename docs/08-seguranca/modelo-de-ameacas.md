# Modelo de ameaças

## Ativos

- credenciais e tokens;
- dados cadastrais e de contato;
- prontuários, anamneses, evoluções e anexos;
- documentos gerados e exportações;
- agenda e telemedicina;
- valores financeiros e billing;
- logs de auditoria;
- chaves de criptografia, banco, SMTP, Azure e Asaas.

## Fronteiras de confiança

```mermaid
flowchart LR
    Internet -->|HTTPS| Frontend
    Frontend -->|Bearer JWT| API
    API -->|credenciais| Banco
    API -->|connection string| Storage
    API -->|API key| Asaas
    Asaas -->|webhook token| API
    Operador -->|staff| Admin
```

## Ameaças prioritárias

| Ameaça | Vetor | Controles atuais | Lacuna |
| --- | --- | --- | --- |
| Sequestro de sessão | XSS age na página aberta | tokens em cookies HttpOnly, CSRF, CSP com nonce em scripts, sanitização clínica | um XSS ainda pode agir em nome da pessoa; estilos inline aceitos |
| IDOR/acesso cruzado | alterar IDs em rotas | selectors, querysets, permissions | revisão integral por endpoint |
| Vazamento clínico | logs, exports, storage | criptografia, auditoria mínima, filtros | storage/backup operacionais |
| Elevação de privilégio | role/staff/grupos | role readonly, permissões Django | governança e revisão periódica |
| Upload malicioso | arquivo disfarçado | limite, MIME, magic bytes, quarentena e scanner | ClamAV ativo ainda não comprovado em staging e produção |
| Webhook falso/replay | endpoint público | token, compare_digest, dedupe | dev aceita sem token |
| Compromisso de segredo | `.env`, log ou CI | `.gitignore`, validação de força | secret manager/rotação |
| Corrupção/ransomware | banco/storage | constraints, snapshots | backup imutável/restauração |
| Mistura entre clínicas | referência a dados de outra organização | organização em cada recurso, vínculo conferido a cada requisição, testes de leitura e escrita cruzadas | rotas públicas, caches e integrações ainda dependem de revisão |
| Abuso de admin | staff excessivo | permissions, testes confidenciais | MFA/rede/auditoria externa |

## Hipóteses

- o ambiente usa TLS válido;
- banco e storage não são públicos;
- segredos não são compartilhados entre finalidades;
- processos operacionais respeitam menor privilégio;
- usuários não compartilham contas.

Se uma hipótese não for verdadeira, o risco precisa ser reavaliado.

[Voltar](README.md)
