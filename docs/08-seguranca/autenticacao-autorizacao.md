# Autenticação e autorização

## Autenticação

### Implementado

- e-mail único;
- password validators;
- Argon2;
- mensagens genéricas;
- dummy hashing;
- bloqueio após cinco falhas por 30 minutos;
- JWT access/refresh;
- rotação e blacklist;
- refresh vinculado ao hash atual da senha;
- sessões persistidas e revogáveis por dispositivo;
- claim `sid` compartilhada entre access e refresh;
- proteção contra replay e refresh concorrente por lock transacional;
- logout do dispositivo atual;
- logout de todas as sessões;
- listagem e revogação de dispositivo pelo proprietário;
- invalidação de sessões após troca ou redefinição de senha;
- validação de sessão ativa em cada autenticação JWT;
- reset com token Django e timeout configurável;
- rate limit em produção;
- verificação em duas etapas (TOTP), que cada clínica pode exigir de quem acessa prontuário;
- confirmação de e-mail antes de enviar convites e mensagens;
- tela de segurança para ver e encerrar sessões;
- redefinição de senha e confirmação de e-mail enviadas pelo Celery;
- access e refresh armazenados pelo BFF em cookies HttpOnly;
- CSRF double-submit para operações mutáveis;
- validação de origem nos endpoints públicos de autenticação.

### Fluxo

```text
Login/cadastro no navegador
→ Route Handler Next.js
→ Django valida credenciais e cria AuthSession
→ Next.js remove tokens da resposta
→ Next.js define elo_access e elo_refresh como HttpOnly
→ navegador recebe somente dados não sensíveis
```

O proxy `/api/backend/*` lê o access token no servidor Next.js e adiciona o header `Authorization`. O JavaScript do navegador nunca lê access ou refresh.

### Compatibilidade

`AUTH_REQUIRE_SESSION_CLAIM` é desativado explicitamente em desenvolvimento e testes durante a transição de tokens legados. Na ausência desse override, tokens sem `sid` são rejeitados. Não habilite compatibilidade legada em produção após a migração.

### Pendente/recomendado

- exigir a verificação em duas etapas também no Django Admin;
- detecção e notificação de login anômalo;
- confirmação de senha para ações críticas;
- entrega pela fila dos três e-mails que ainda saem na requisição ([limitação 11](../01-visao-geral/limitacoes.md)).

## Autorização

### Implementado

- `IsAuthenticated` global;
- permission classes específicas;
- filtros por organização ativa e por terapeuta;
- permissões por papel na organização;
- object permissions;
- codenames explícitos para conteúdo confidencial;
- role readonly no perfil;
- permissões Django no admin;
- middleware Next.js limitado à navegação, sem decidir autorização por role.

### Regras obrigatórias

- nunca confiar em papel ou tenant informados pelo navegador;
- nunca usar apenas esconder botão como autorização;
- filtrar queryset antes de buscar objeto;
- testar leitura, escrita, exportação e download separadamente;
- não conceder acesso confidencial só por `is_superuser` na lógica de records;
- validar propriedade de refresh, sessão, paciente, consulta, documento, pagamento e job;
- retornar 404 quando apropriado para não revelar recursos de outro escopo.

## Multi-tenancy

Os dados são isolados por organização: o backend confere o vínculo ativo da pessoa e aplica o papel dela naquela clínica. Regras, testes e o que ainda depende de revisão estão em [Segurança multi-tenant](multi-tenancy.md).

[Voltar](README.md)
