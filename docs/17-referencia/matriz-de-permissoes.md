# Matriz de permissões por organização

A autorização utiliza capacidades da membership ativa. O papel global legado do usuário não concede acesso tenant-owned.

| Capacidade | Owner | Admin | Therapist | Receptionist | Finance | Viewer |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Visualizar organização | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Alterar organização | ✓ | ✓ |  |  |  |  |
| Gerenciar membros | ✓ | ✓ |  |  |  |  |
| Gerenciar convites | ✓ | ✓ |  |  |  |  |
| Transferir propriedade | ✓ |  |  |  |  |  |
| Gerenciar billing | ✓ | ✓ |  |  |  |  |
| Visualizar pacientes | ✓ | ✓ | vinculados | administrativo | administrativo | leitura mínima |
| Criar pacientes | ✓ | ✓ | próprios | administrativo |  |  |
| Alterar pacientes | ✓ | ✓ | próprios | não¹ |  |  |
| Visualizar agenda | ✓ | ✓ | própria | ✓ |  | leitura |
| Gerenciar agenda | ✓ | ✓ | própria | ✓ |  |  |
| Visualizar prontuário | regras clínicas | regras clínicas | vinculados |  |  |  |
| Criar evolução | regras clínicas | regras clínicas | vinculados |  |  |  |
| Exportar prontuário | autorizado | autorizado | autorizado |  |  |  |
| Visualizar financeiro | ✓ | ✓ | limitado |  | ✓ |  |
| Gerenciar financeiro | ✓ | ✓ | limitado |  | ✓ |  |
| Gerenciar comunicações | ✓ | ✓ | vinculadas | operacional |  |  |
| Exportar relatórios | ✓ | ✓ | permitidos |  | financeiros |  |

¹ O cargo tem a capacidade `patients.update`, mas o alcance `patients.manage` não inclui a recepção, então a API responde 403 ao alterar um paciente.

## Regras invariantes

- Nenhum papel remove o último owner ativo.
- Admin não transfere propriedade.
- Therapist não recebe acesso automático a registros confidenciais de outro autor.
- Receptionist não acessa evolução, anamnese, plano terapêutico ou documento clínico interno.
- Finance não acessa conteúdo clínico.
- Viewer não executa escrita ou exportação sensível.
- Viewer vê modelos de documentos e formulários, nunca respostas nem documentos emitidos de pacientes.
- Membership suspensa ou revogada não concede capacidade.
- Organização suspensa ou arquivada não aceita escrita operacional.

## Capacidades canônicas

```text
organization.view
organization.update
organization.manage_members
organization.manage_invitations
organization.manage_settings
organization.manage_billing
organization.transfer_ownership
patients.view
patients.create
patients.update
patients.archive
patients.export
scheduling.view
scheduling.manage
records.view
records.create
records.update
records.export
records.view_confidential
finances.view
finances.manage
documents.view
documents.manage
documents.view_issued
forms.view
forms.manage
forms.view_answers
communications.view
communications.manage
reports.view
reports.export
assistant.use
```

Novas capacidades devem ser adicionadas à matriz centralizada e cobertas por testes. Não espalhar comparações diretas de papel em views ou serializers.

## Configurações por seção

Cada seção tem `settings.<seção>_view` e `settings.<seção>_manage`, em `permissions/sections.py`. Padrão:

| Seção | Vê | Altera |
|---|---|---|
| Clínica, agenda, feriados, tipos, convênios | todos | Owner, Admin |
| Dados bancários, repasse | Owner, Admin, Finance | Owner, Admin, Finance |
| Categorias de despesa, fornecedores | Owner, Admin, Therapist, Finance | Owner, Admin, Finance |
| Nota fiscal, recebimento online | Owner, Admin, Therapist, Finance | Owner, Admin |
| Salas, agendamento online | Owner, Admin, Therapist, Receptionist, Viewer | Owner, Admin |
| Documentos | Owner, Admin, Therapist, Viewer | Owner, Admin |
| WhatsApp | Owner, Admin, Therapist, Receptionist | Owner, Admin |
| Atendimento e cobrança | Owner, Admin, Therapist | Owner, Admin |

Clínica, agenda, feriados, salas, tipos, convênios, categorias, fornecedores, recebimento online e WhatsApp alimentam outras telas. Neles, "vê" decide a tela de Configurações; a leitura do dado segue a área que o usa. `organization.manage_settings` sobra só para o guia "Configure sua clínica".

## Onde fica a regra

Tudo em `backend/apps/organizations/permissions/`:

- `has_capability(membership, permissão)`: a pessoa pode?
- `scope_for(membership, área)` e `is_limited(membership, área)`: sobre a clínica toda, só o próprio, ou nada? Alcance sozinho não autoriza.
- `practices`, `is_owner`, `is_management`, `is_professional`: características fixas do cargo, não permissões.
- `capability_q`, `scope_q`, `practicing_q`, `front_desk_q`, `owner_q`: as mesmas perguntas em consultas ao banco.

`test_role_single_source.py` falha se outro arquivo comparar o cargo. O papel antigo da conta (`User.role`) ainda aparece em alguns módulos, listados e contados no mesmo teste.

A interface não tem matriz própria: `organizations/context/` e `organizations/{id}/activate/` entregam `capabilities` e `scopes` (alcance por área) no vínculo ativo.
