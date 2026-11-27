# Módulo de organizações

## Finalidade

Permitir que o Elo Terapêutico seja usado tanto por um profissional individual quanto por uma clínica com equipe, usando o mesmo modelo de isolamento de dados.

## Funcionalidades

- criação de consultório individual, clínica ou empresa;
- membership por usuário e organização;
- papéis e capacidades centralizadas;
- convite seguro por e-mail;
- organização ativa por contexto validado;
- perfil profissional específico por vínculo;
- configurações institucionais e de atendimento;
- onboarding persistido em seis etapas;
- seletor de organização no dashboard;
- auditoria e comandos de integridade;
- backfill idempotente de dados legados.

## Fluxo individual

```text
cadastro
  -> organização individual
    -> membership owner
      -> perfil profissional
        -> onboarding
          -> dashboard
```

O documento é opcional. O profissional pode convidar equipe posteriormente sem migrar pacientes ou prontuários.

## Fluxo clínica

```text
cadastro do responsável
  -> organização clínica
    -> owner
      -> configurações
        -> convites
          -> memberships por papel
```

## Papéis

- owner;
- admin;
- therapist;
- receptionist;
- finance;
- viewer.

## Telas

- `/onboarding`;
- `/dashboard/configuracoes/organizacao`;
- `/dashboard/configuracoes/equipe`;
- `/dashboard/configuracoes/perfil-profissional`;
- `/dashboard/configuracoes/atendimento`;
- `/convites/aceitar/{token}`.

## Segurança

- tokens de convite persistidos apenas como hash;
- autorização no backend;
- recursos tenant-owned filtrados por organização;
- relações cruzadas rejeitadas;
- cache invalidado ao trocar de tenant;
- organização suspensa ou arquivada sem escrita operacional;
- logs sem conteúdo clínico ou credenciais.

## Limitação temporária

O Billing continua resolvendo a assinatura pelo owner da organização. A implementação não cria cobrança por membro nem duplica assinaturas existentes.

Telemedicina permanece indicada como indisponível enquanto não houver provedor real de vídeo configurado.

## Convidados e acesso da equipe

- Membros convidados (admin, terapeuta, recepção, financeiro, leitura) não assinam plano próprio. Quando a pessoa não tem assinatura válida, `get_entitlement` libera o acesso pela assinatura do proprietário da organização ativa, com o código `TEAM_ACCESS` e `onboarding_required=false`. Se a assinatura da clínica vencer, a equipe perde o acesso junto.
- Cadastro de convidado: `POST /api/v1/auth/register/` aceita `invitation_token`. Com ele, o e-mail precisa ser o convidado e o convite precisa estar pendente. A conta é criada sem plano e sem CRP, o e-mail fica confirmado (a pessoa abriu o link enviado a ele), o convite é aceito na mesma transação e a resposta traz `next: "/dashboard"`.
- A tela `/convites/aceitar/{token}` tem o cadastro embutido ("Criar conta"). O login com `?next=/convites/...` volta para o convite mesmo sem plano.
- O frontend espelha a matriz de capacidades em `features/organizations/capabilities.ts`, só para esconder menus e consultas que o papel não pode usar. A autorização continua no backend.
