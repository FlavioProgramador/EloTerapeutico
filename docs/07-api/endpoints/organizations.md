# API de organizações

Base: `/api/v1/organizations/`

Todas as rotas autenticadas aceitam `X-Organization-ID`. O header não concede acesso; o backend confirma membership ativa.

## Organizações

| Método | Rota | Descrição |
|---|---|---|
| GET | `/organizations/` | Lista organizações acessíveis |
| POST | `/organizations/` | Cria organização e membership owner |
| GET | `/organizations/{id}/` | Detalha organização permitida |
| PATCH | `/organizations/{id}/` | Atualiza dados institucionais |
| GET | `/organizations/context/` | Retorna organização/membership ativa (com `capabilities` e `scopes`, as permissões e o alcance efetivos) e opções |
| POST | `/organizations/{id}/activate/` | Valida e ativa o contexto solicitado |

## Membros

| Método | Rota | Descrição |
|---|---|---|
| GET | `/organizations/{id}/members/` | Lista memberships |
| POST | `/organizations/{id}/members/` | Cria vínculo administrativo permitido |
| GET | `/organizations/{id}/members/{membership_id}/` | Detalha membro |
| PATCH | `/organizations/{id}/members/{membership_id}/` | Altera papel ou status |
| DELETE | `/organizations/{id}/members/{membership_id}/` | Revoga membership |

O backend impede remover o último owner ativo e limita ações exclusivas de propriedade.

## Convites

| Método | Rota | Descrição |
|---|---|---|
| GET | `/organizations/{id}/invitations/` | Lista convites da organização |
| POST | `/organizations/{id}/invitations/` | Cria e agenda envio do convite |
| POST | `/organizations/{id}/invitations/{invitation_id}/resend/` | Revoga token anterior e reenvia |
| POST | `/organizations/{id}/invitations/{invitation_id}/revoke/` | Revoga convite |
| POST | `/organizations/invitations/accept/` | Aceita token para o e-mail autenticado |

Tokens são retornados apenas no fluxo de entrega necessário e persistidos somente como hash. Convites expiram, são de uso único e não podem ser reutilizados.

## Configurações e perfil

| Método | Rota |
|---|---|
| GET/PATCH | `/organizations/{id}/clinic/` |
| GET/PATCH | `/organizations/{id}/clinic/setup/` |
| GET/PATCH | `/organizations/{id}/clinic/bank/` |
| GET/POST/DELETE | `/organizations/{id}/clinic/logo/` |
| GET/PATCH | `/organizations/{id}/clinic/professional/` |
| GET/POST | `/organizations/{id}/holidays/` |
| POST | `/organizations/{id}/holidays/national/` |
| PATCH/DELETE | `/organizations/{id}/holidays/{holiday_id}/` |
| GET/PATCH | `/organizations/{id}/settings/` |
| GET/PATCH | `/organizations/{id}/professional-profile/` |

O perfil profissional pertence à membership, permitindo dados diferentes em cada organização.

## Onboarding

| Método | Rota | Descrição |
|---|---|---|
| GET | `/organizations/{id}/onboarding/` | Retorna estado persistido |
| PATCH | `/organizations/{id}/onboarding/` | Salva etapa e seções permitidas |
| POST | `/organizations/{id}/onboarding/complete/` | Valida e conclui onboarding |

## Erros semânticos

- `ORGANIZATION_CONTEXT_REQUIRED`
- `ORGANIZATION_NOT_FOUND` (também quando a pessoa não tem vínculo ativo)
- `ORGANIZATION_SUSPENDED`
- `MFA_SETUP_REQUIRED`
- `OWN_MFA_REQUIRED`
- `MEMBERSHIP_NOT_ACTIVE`
- `LAST_OWNER_REMOVAL`
- `INVITATION_EXPIRED`
- `INVITATION_ALREADY_USED`
- `INVITATION_REVOKED`
- `INVITATION_EMAIL_MISMATCH`
- `INVITATION_INVALID`
- `ONBOARDING_INCOMPLETE`
- `CROSS_TENANT_RELATIONSHIP`

## Encerramento

`/organizations/{id}/closure/`, só para o proprietário: GET (situação), POST (`name`, `password`, `reason`) e DELETE (desistir).

Respostas não devem revelar se uma organização ou recurso de outro tenant existe.
