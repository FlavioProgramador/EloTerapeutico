# Segurança multi-tenant

## Objetivo

Impedir que um usuário autenticado de uma organização visualize, altere, exporte ou processe dados pertencentes a outra organização.

## Princípios

1. O tenant é explícito e persistido em cada recurso operacional.
2. O frontend não é fonte de autorização.
3. `X-Organization-ID` é apenas uma preferência de contexto; o backend valida a membership em todas as requisições.
4. Selectors recebem `organization` explicitamente.
5. Services definem o tenant a partir do contexto autenticado, nunca de um campo livre do payload.
6. Tasks, relatórios, exportações e arquivos carregam `organization_id`.
7. Respostas de acesso cruzado não revelam a existência do recurso. O handler da API troca o texto padrão do `get_object_or_404`, que cita o modelo consultado, por uma mensagem única.

## Resolução do tenant

O autenticador tenant-aware executa após a validação do JWT e da sessão revogável:

```text
JWT válido
  -> sessão ativa
    -> X-Organization-ID válido
      -> membership ativa
        -> organization ativa
          -> request.organization
          -> request.organization_membership
```

Organizações suspensas ou arquivadas não fornecem contexto operacional.

## Papéis e capacidades

Permissões são verificadas por capacidades centralizadas. Não utilizar verificações espalhadas como `if user.role == "admin"`.

O papel global legado do usuário não substitui a membership. Um usuário pode ser terapeuta em uma organização e administrador em outra.

## Relações cruzadas

Services e models validam, entre outros:

- paciente e consulta na mesma organização;
- consulta, sala, pacote e recorrência no mesmo tenant;
- evolução, anamnese, documento e exportação ligados ao paciente da organização;
- profissional com membership ativa;
- arquivo e relatório filtrados pelo tenant;
- cache e idempotência incluindo organização.

## Logs

Não registrar:

- conteúdo clínico;
- token de convite;
- senha ou JWT;
- CPF completo;
- documentos ou payload bruto.

A auditoria persiste `organization` separadamente e aceita recursos UUID sem converter identificadores para inteiro.

## Teste obrigatório

Todo novo recurso tenant-owned deve possuir teste com duas organizações:

1. criar dado no tenant A;
2. autenticar usuário do tenant B;
3. tentar listar, detalhar, alterar, excluir e exportar;
4. confirmar resposta segura e ausência do dado.

## Verificações automáticas

- `apps/core/tests/test_role_leaks.py`: lê todas as rotas `api/v1`, com todos os ids conhecidos, por papel e a partir de outra clínica, procurando marcas de prontuário e de valores. Inclui downloads de anexo, export clínico e nota fiscal.
- `apps/core/tests/test_cross_tenant_writes.py`: tenta `POST`, `PUT`, `PATCH` e `DELETE` em toda rota que contenha um id da outra clínica e exige que nada mude no banco.
- `apps/scheduling/tests/test_agenda_tenant_scope.py`: horários livres e bloqueios só aceitam profissional que atende na clínica ativa, mesmo quando o id vem no corpo da requisição.
- `apps/communications/tests/test_automation_flows.py`: lembretes e cobranças agendados com duas clínicas nunca misturam paciente, modelo, destinatário ou conteúdo.
- `frontend/e2e/multi-tenant.spec.ts`: E2E com duas clínicas, dona e recepção, pela BFF e pela tela (workflow `auth-e2e.yml`, semeado por `seed-multi-tenant.py`).
- `audit_tenant_integrity --fail-on-error`: roda no CI após o seed E2E. Em ambientes implantados, agende-o diariamente (cron ou job da plataforma) com `--format=json --report-file` e trate código de saída diferente de zero como alerta; veja [Backfill de organizações](../12-operacao/backfill-organizacoes.md#validação).
