# Autenticação e permissões

## Visão geral

O backend usa um usuário customizado (`users.User`), Django REST Framework e Simple JWT. A autenticação padrão configurada é `SubscriptionJWTAuthentication`, que combina a validação do token com regras de acesso relacionadas à assinatura.

## Fluxo de autenticação

```mermaid
sequenceDiagram
    participant U as Usuário
    participant API as API
    participant JWT as Simple JWT
    participant B as Billing

    U->>API: credenciais
    API->>API: valida usuário e bloqueio
    API->>JWT: emite access e refresh
    JWT-->>U: tokens
    U->>API: Bearer access token
    API->>JWT: valida assinatura, expiração e revogação
    API->>B: verifica condição de acesso por assinatura
    B-->>API: acesso permitido ou negado
    API-->>U: resposta do endpoint
```

## Access e refresh tokens

Configuração padrão:

- access token: 30 minutos, ajustável por `JWT_ACCESS_MINUTES`;
- refresh token: 7 dias, ajustável por `JWT_REFRESH_DAYS`;
- rotação de refresh token habilitada;
- blacklist do refresh anterior habilitada;
- atualização de último login habilitada;
- claim de revogação vinculada ao hash de senha.

A troca de senha pode invalidar tokens existentes porque a claim de revogação deixa de corresponder ao estado atual do usuário.

## Login e bloqueio de conta

O fluxo de login deve:

1. validar credenciais sem revelar se o e-mail existe;
2. considerar tentativas falhas e janela de bloqueio;
3. limpar ou reduzir o contador após autenticação válida, conforme a regra implementada;
4. registrar somente metadados necessários para segurança;
5. nunca registrar senha, token ou payload completo.

Mensagens públicas devem permanecer genéricas para reduzir enumeração de contas.

## Login com Google e Microsoft

Além de e-mail e senha, a pessoa pode entrar com Google ou Microsoft (OpenID Connect, code + PKCE, feito no servidor). Quando o e-mail já tem conta, a ligação só acontece depois de confirmar a senha do Elo uma vez. Fluxo, regras e configuração em [login-social.md](login-social.md).

## Verificação em duas etapas

Opcional por usuário, em Configurações › Segurança, salvo quando a clínica exige (abaixo). Usa app autenticador (TOTP, RFC 6238: 6 dígitos, passo de 30 s, tolerância de um passo), com 10 códigos de recuperação de uso único.

- o segredo fica em `MFADevice.secret` (campo criptografado); dos códigos de recuperação só o HMAC é guardado;
- um código aceito não vale de novo (`last_used_step`);
- com a verificação ativa, `POST /auth/login/` com senha certa devolve `{"mfa_required": true, "mfa_token": …}` e nenhum token. O BFF guarda o desafio em cookie HttpOnly (`elo_mfa`, 5 min) e a sessão só sai em `POST /auth/login/mfa/` com o código. Login com Google/Microsoft e a conexão de conta passam pelo mesmo desafio;
- o desafio deixa de valer se a senha mudar; 5 códigos errados bloqueiam a conta por 30 minutos, como no login;
- ativar e desativar geram evento na auditoria; desativar e gerar novos códigos exigem um código válido.

Rotas: `GET /auth/mfa/`, `POST /auth/mfa/setup/`, `/confirm/`, `/disable/`, `/recovery-codes/`, `POST /auth/login/mfa/`. Testes em `apps/users/tests/test_mfa.py`.

### Exigida pela clínica

`OrganizationSettings.require_mfa`, desligado por padrão. Proprietário e administrador mudam em Configurações › Equipe (`GET/PATCH /organizations/<id>/security/`), e cada mudança vai para a auditoria.

- alcança os cargos com alguma permissão clínica na matriz (`CLINICAL_CAPABILITIES`): hoje proprietário, administrador e terapeuta;
- quem ainda não ativou recebe 403 `MFA_SETUP_REQUIRED` nas rotas da clínica. Seguem abertos a conta (`/auth/`), a assinatura, a lista e a troca de clínicas. O contexto traz `active_membership.mfa_setup_required`, que a interface usa para mostrar a configuração;
- a regra é conferida a cada pedido, então vale para sessões abertas e para login com Google/Microsoft;
- cada clínica segue a própria política. O prontuário aceita qualquer clínica da pessoa, não só a ativa; por isso `has_capability` e `capability_q` também negam as permissões clínicas enquanto falta o TOTP;
- só liga quem já ativou o próprio TOTP (409 `OWN_MFA_REQUIRED`). Quem desativar o seu depois volta à tela de configuração, sem ficar trancado fora;
- mensagens automáticas da clínica continuam saindo.

Testes em `apps/organizations/tests/test_mfa_policy.py`.

## Confirmação de e-mail

Cadastros por senha recebem um link (`/confirmar-email?token=…`, válido por 3 dias, assinado com o e-mail da época). Até a confirmação, o painel mostra um aviso com "Reenviar link" (`POST /auth/email/resend/`, 3 por hora). Cadastros por Google/Microsoft já chegam confirmados. Contas anteriores ao recurso foram marcadas como confirmadas na migration `0008_email_verification`. O perfil expõe `email_verified`.

Sem confirmar, o backend recusa com `EMAIL_NOT_VERIFIED` (`require_verified_email`):

- convite de equipe, reenvio de convite e inclusão direta de alguém já cadastrado;
- mensagem a paciente enviada, agendada ou reenviada pela pessoa, inclusive ao abrir o WhatsApp manual (o link só sai por `open-manual`), também a partir de documentos, formulários e cadastro. Essas telas respondem 409 com a mesma mensagem.

Continuam livres: leitura, prontuário, agenda, rascunhos, automações, resposta a pedido de horário online e atualização de um convite de atendimento online que o paciente já recebeu. `create_communication(automated=True)` marca o que uma automação dispara.

Também confirmam o e-mail: aceitar um convite, redefinir a senha pelo link e entrar com Google/Microsoft usando o mesmo endereço verificado. Reenviar o link e configurar o TOTP não dependem de plano em dia. Testes em `apps/users/tests/test_unverified_sender.py`.

## Recuperação de senha

O fluxo deve usar token de uso único e prazo configurado por `PASSWORD_RESET_TIMEOUT`. A resposta pública não deve confirmar a existência da conta.

Após redefinição:

- a senha deve ser reprocessada pelos hashers configurados;
- sessões e tokens incompatíveis devem ser invalidados;
- o evento deve ser auditado sem armazenar a nova senha ou o token;
- links expirados, alterados ou reutilizados devem ser rejeitados.

## Hash de senha

Ordem configurada:

1. Argon2;
2. PBKDF2;
3. PBKDF2-SHA1 para compatibilidade de hashes antigos.

Novas senhas devem ser gravadas pelo primeiro hasher disponível. Hashes legados podem ser atualizados após autenticação válida pelo mecanismo do Django.

## Permissions globais

A configuração padrão do DRF exige `IsAuthenticated`. Endpoints públicos ou de autenticação devem declarar explicitamente permissions diferentes.

Uma permission deve documentar:

- perfis aceitos;
- condições globais;
- regras por objeto;
- ações permitidas;
- motivo das principais negações;
- interação com assinatura, proprietário, autoria e status.

## Permissões por proprietário

O acesso a pacientes, consultas, transações, documentos, formulários e relatórios deve ser limitado ao profissional autenticado ou a uma relação autorizada.

Padrão recomendado:

```python
queryset = Resource.objects.filter(owner=request.user)
```

A filtragem no queryset deve ser complementada por validação de relações recebidas no payload. Uma permission de objeto não corrige um queryset que já expôs dados de outro usuário.

## Prontuário e confidencialidade

Evoluções confidenciais exigem controles adicionais:

- acesso pelo autor ou permission específica;
- preservação da autoria;
- auditoria de leitura e alteração quando aplicável;
- ausência de conteúdo clínico integral em logs;
- proteção de anexos pelo mesmo escopo.

## Administradores e Django Admin

Superusuários e equipe interna podem possuir acesso ampliado no backoffice, mas isso não elimina a necessidade de:

- registrar acesso sensível;
- restringir exportações;
- evitar exibição de segredos;
- revisar permissões por model;
- aplicar princípio do menor privilégio.

Não se deve presumir que todo usuário com acesso ao Admin pode visualizar conteúdo clínico completo.

## Controle por assinatura

O billing pode limitar recursos de usuários sem assinatura válida, em teste expirado, cancelados ou inadimplentes. A regra exata deve ser centralizada em autenticação/permissions ou services de billing, evitando verificações divergentes em cada view.

Estados de assinatura devem distinguir, conforme models e services atuais:

- período de teste;
- ativa;
- em carência;
- vencida ou inadimplente;
- cancelada;
- encerrada.

A documentação OpenAPI deve declarar respostas `403` quando uma assinatura válida for pré-condição.

## Rate limiting

Endpoints de login, recuperação de senha, webhooks e links públicos devem aplicar rate limiting quando configurado. O cache local serve ao desenvolvimento, mas produção distribuída deve usar backend de cache compartilhado se múltiplas instâncias precisarem compartilhar limites.

## Checklist para novas permissions

- [ ] filtra o queryset pelo usuário antes de buscar o objeto;
- [ ] valida relações do payload no mesmo escopo;
- [ ] diferencia permissão global e por objeto;
- [ ] não revela a existência de recurso alheio;
- [ ] considera status ativo/arquivado quando necessário;
- [ ] considera autoria e confidencialidade;
- [ ] considera assinatura quando aplicável;
- [ ] possui testes de acesso permitido e negado;
- [ ] documenta o comportamento no schema OpenAPI.
