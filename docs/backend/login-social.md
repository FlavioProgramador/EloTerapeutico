# Login com Google e Microsoft

O Elo aceita entrar e criar conta com Google ou Microsoft, além de e-mail e senha. É OpenID Connect com o fluxo de autorização (code + PKCE), feito inteiro no servidor: o navegador nunca recebe tokens do provedor nem do Elo.

## Como funciona

```mermaid
sequenceDiagram
    participant N as Navegador
    participant B as BFF (Next)
    participant D as Django
    participant P as Google/Microsoft

    N->>B: GET /api/auth/oauth/google/start
    B->>D: POST auth/oauth/google/start/
    D-->>B: URL do provedor + flow assinado (state, nonce, PKCE)
    B-->>N: 303 para o provedor + cookie elo_oauth_flow (HttpOnly)
    N->>P: escolhe a conta
    P-->>N: 302 /api/auth/oauth/google/callback?code&state
    N->>B: GET callback (com o cookie)
    B->>D: POST auth/oauth/google/callback/ {code, state, flow}
    D->>P: troca o code (client secret + code_verifier)
    D->>D: valida id_token (JWKS, iss, aud, exp, nonce, e-mail confirmado)
    D-->>B: authenticated | link_required | signup_required
    B-->>N: cookies de sessão ou cookie elo_oauth_pending + redirecionamento
```

Os três desfechos:

| Situação | O que acontece |
| --- | --- |
| A conta do provedor já está conectada | Entra direto. A sessão é a mesma do login por senha (`AuthSession`, refresh rotativo). |
| O e-mail já tem conta no Elo, sem conexão | A pessoa confirma a **senha do Elo uma vez** em `/login?conectar=google`. Nunca conectamos sozinhos só porque o e-mail bate. |
| E-mail novo | Vai para `/register?social=google`, etapa "Seu consultório", com aceite obrigatório dos termos e da privacidade. A conta nasce sem senha local; dá para criar uma em "Esqueci minha senha". |

Regras:

- só entra quem tem e-mail **confirmado** no provedor. No Google é a claim `email_verified`. Na Microsoft, contas pessoais (outlook.com, hotmail.com) são aceitas; contas corporativas precisam da claim opcional `xms_edov` (veja abaixo);
- vincular com senha usa o mesmo contador de tentativas e bloqueio do login;
- conta inativa ou bloqueada não entra pelo provedor;
- conectar ou cadastrar gera evento de auditoria (`users.SocialAccount`), sem tokens nem dados do provedor;
- `state`, `nonce`, verificador PKCE e os pedidos pendentes viajam assinados (`django.core.signing`) e expiram em 10 e 15 minutos;
- o proxy genérico `/api/backend` bloqueia `auth/oauth/*`; só as rotas próprias do BFF falam com esses endpoints;
- o BFF só redireciona para `accounts.google.com` e `login.microsoftonline.com`.

Código: `backend/apps/users/services/social_auth.py`, `backend/apps/users/api/social.py`, modelo `SocialAccount`, e no frontend `src/app/api/auth/oauth/*` e `src/features/auth/components/`. Testes em `backend/apps/users/tests/test_social_auth.py`.

## Configurar o Google

1. Abra o [Google Cloud Console](https://console.cloud.google.com/), crie ou escolha um projeto.
2. Em **APIs e serviços → Tela de permissão OAuth**, configure o app como **Externo**, com nome, e-mail de suporte, logo e os links de privacidade e termos do site. Escopos: `openid`, `email`, `profile`.
3. Em **Credenciais → Criar credenciais → ID do cliente OAuth**, tipo **Aplicativo da Web**.
4. Em **URIs de redirecionamento autorizados**, adicione:
   - desenvolvimento: `http://localhost:3000/api/auth/oauth/google/callback`
   - produção: `https://SEU-DOMINIO/api/auth/oauth/google/callback`
5. Copie o ID e a chave secreta para `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` no `.env` do backend (nunca no Git).
6. Enquanto o app estiver "Em teste" no Google, só os e-mails cadastrados como testadores conseguem entrar. Publique o app para liberar a todos.

## Configurar a Microsoft

1. No [portal do Azure](https://portal.azure.com/), abra **Microsoft Entra ID → Registros de aplicativo → Novo registro**.
2. Tipos de conta: "Contas em qualquer diretório organizacional e contas Microsoft pessoais" (combina com `MICROSOFT_OAUTH_TENANT=common`).
3. **URI de redirecionamento**, plataforma **Web**:
   - desenvolvimento: `http://localhost:3000/api/auth/oauth/microsoft/callback`
   - produção: `https://SEU-DOMINIO/api/auth/oauth/microsoft/callback`
4. Em **Certificados e segredos**, crie um segredo do cliente. Guarde o **valor** (aparece uma vez só).
5. Preencha `MICROSOFT_OAUTH_CLIENT_ID` (ID do aplicativo/cliente) e `MICROSOFT_OAUTH_CLIENT_SECRET`.
6. Para aceitar contas corporativas: em **Configuração de token → Adicionar declaração opcional → ID**, marque `xms_edov` (e-mail de domínio verificado). Sem ela, só contas pessoais entram.
7. Para restringir a uma empresa, use o ID do tenant em `MICROSOFT_OAUTH_TENANT`.

O segredo da Microsoft expira (o padrão é 6 a 24 meses): anote a data para renovar.

## Verificar

- `GET /api/auth/oauth/providers` lista só os provedores com ID e segredo preenchidos; a tela mostra os botões a partir dessa lista.
- `FRONTEND_URL` precisa ser exatamente a origem do site, porque compõe a URL de retorno.
- Erros voltam para `/login?erro=<código>` com uma mensagem amigável (cancelado, expirado, e-mail não confirmado, etc.).

[Voltar à documentação do backend](README.md)
