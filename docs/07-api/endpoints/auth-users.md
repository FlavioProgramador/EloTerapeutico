# Endpoints — Autenticação e usuários

## POST `/api/v1/auth/register/`

Cadastro público. Valida confirmação e força da senha. Retorna mensagem, tokens e perfil. Rate limit 10/minuto quando ativo.

## POST `/api/v1/auth/login/`

Payload: `email`, `password`. Retorna `access`, `refresh`, `user`; com a verificação em duas etapas ativa, retorna `mfa_required` e `mfa_token`, sem tokens. Mensagem de falha é genérica. Rate limit 5/minuto.

## POST `/api/v1/auth/logout/`

Não exige access token. Payload: `refresh`. Encerra a sessão daquele refresh.

## POST `/api/v1/auth/logout-all/`

JWT. Encerra todas as sessões da pessoa, inclusive a atual. Retorna `message` e `revoked_sessions`.

## Sessões

JWT; só alcançam as sessões da própria pessoa.

- GET `/api/v1/auth/sessions/`: sessões ativas, com `public_id`, `user_agent`, datas e `is_current`;
- POST `/api/v1/auth/sessions/{public_id}/revoke/`: encerra uma sessão; 404 se não for da pessoa;
- POST `/api/v1/auth/sessions/revoke-others/`: encerra todas, menos a atual. Retorna `revoked_sessions`; 400 se a sessão atual não puder ser identificada.

## Verificação em duas etapas

- GET `/api/v1/auth/mfa/`: situação;
- POST `/api/v1/auth/mfa/setup/`, `/confirm/`, `/disable/` e `/recovery-codes/`: 10/minuto por pessoa;
- POST `/api/v1/auth/login/mfa/`: público; troca `mfa_token` e `code` por uma sessão; 10/minuto.

Regras em [Autenticação e permissões](../../backend/authentication-and-permissions.md).

## Confirmação de e-mail

- POST `/api/v1/auth/email/confirm/`: público; payload `token`; 20/minuto;
- POST `/api/v1/auth/email/resend/`: JWT; 3/hora.

## Contas conectadas (Google e Microsoft)

JWT.

- GET `/api/v1/auth/social-accounts/`: `accounts` (`provider`, `provider_name`, `email`, `created_at`, `last_login_at`) e `has_password`;
- DELETE `/api/v1/auth/social-accounts/{provider}/`: desconecta e registra na auditoria. Responde 204; 400 com `NOT_LINKED` se não houver ligação, ou `LAST_LOGIN_METHOD` se for a única forma de entrar.

As rotas do login social estão em [login-social.md](../../backend/login-social.md).

## POST `/api/v1/auth/token/refresh/`

Payload: `refresh`. Valida usuário ativo e hash da senha, rotaciona e bloqueia token anterior.

## POST `/api/v1/auth/password/change/`

JWT. Campos `current_password`, `new_password`, `new_password_confirm`.

## POST `/api/v1/auth/password/reset/`

Público. Campo `email`. Sempre responde de forma genérica; rate limit 3/hora.

## POST `/api/v1/auth/password/reset/confirm/`

Campos `uidb64`, `token`, `new_password`, `new_password_confirm`.

## GET/PATCH `/api/v1/auth/me/`

Consulta/edita perfil próprio. Role e e-mail são somente leitura.

## `/api/v1/auth/working-hours/`

List/create e detail/update/delete de horários pertencentes ao usuário.

[Voltar à API](../README.md)
