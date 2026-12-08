# Banco de dados

## Tecnologias

- PostgreSQL 15 no Docker Compose;
- `DATABASE_URL` interpretada pelo django-environ;
- SQLite como fallback no desenvolvimento e banco determinístico nos testes.

## Grupos de dados

| Domínio | Entidades principais |
| --- | --- |
| Usuários | `User`, `WorkingHours` |
| Pacientes | `Patient`, `PatientProfessional`, `PatientRegistrationInvite` |
| Prontuário | `Anamnesis`, `Evolution`, `EvolutionAddendum`, `ClinicalDocument`, `ClinicalExport`, `TreatmentGoal` |
| Agenda | `Appointment`, `AppointmentRecurrence`, `ScheduleBlock`, `Room`, `TelemedicineRoom`, pacotes e lembretes |
| Financeiro | `FinancialTransaction`, `MonthlySubscription` |
| Documentos | `DocumentTemplate`, `GeneratedDocument`, `DocumentSequence` |
| Formulários | `FormTemplate`, `TherapeuticForm`, `FormField`, `FormSubmission`, `FormAnswer` |
| Billing | `Plan`, `Subscription`, `Payment`, `WebhookEvent`, `FeatureUsage` |
| Auditoria | `AuditLog` |

## Integridade

O código usa:

- `PROTECT` em vínculos clínicos e documentais que não devem desaparecer em cascata;
- constraints para datas, valores e unicidade;
- indexes por proprietário, status, data e referências externas;
- soft delete/arquivamento em alguns domínios;
- versões e snapshots para preservar histórico;
- criptografia em campos textuais selecionados, não no banco inteiro.

## Migrations

Migrations são a fonte de verdade do schema. Antes de qualquer deploy:

```bash
python manage.py makemigrations --check --dry-run
python manage.py migrate --plan
python manage.py migrate
```

Não gere migrations manualmente em produção. Faça backup e valide rollback antes de alterações destrutivas.

## Multi-tenancy

O tenant é a `Organization` (clínica ou consultório). Os modelos de domínio carregam `organization` (FK para `organizations.Organization`) e as consultas são filtradas pela organização ativa da requisição, resolvida por `tenant_context` a partir do cabeçalho `X-Organization-ID` e validada contra a `OrganizationMembership` do usuário. A chave `therapist`/`user` continua existindo para autoria e ownership dentro da clínica, mas não é mais a fronteira de isolamento.

Relações entre registros (por exemplo, agendamento → paciente) devem apontar para a mesma organização. O comando `audit_tenant_integrity` verifica isso no banco inteiro: registros sem organização, relações cruzadas entre clínicas e memberships inconsistentes. Eventos de conta, como o `AuditLog` de um cadastro feito antes da clínica existir, aparecem como aviso, não como erro. Veja [Segurança multi-tenant](../08-seguranca/multi-tenancy.md).

[Voltar](README.md)
