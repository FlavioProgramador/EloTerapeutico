# Módulo de Agenda

**Status: implementado.**

## Identidade técnica

- pacote Python oficial: `apps.scheduling`;
- app label histórico do Django: `agenda`;
- nome visual do produto: Agenda;
- rota oficial: `/api/v1/scheduling/`.

O pacote Python `apps.agenda` e o alias HTTP `/api/v1/agenda/` foram removidos. O label histórico continua preservado para manter tabelas, migrations, permissões e relações existentes.

## Finalidade

Gerenciar consultas, recorrências, bloqueios, salas, pacotes, sessões de pacote, lembretes e acesso de telemedicina.

## Entidades

- `Appointment`;
- `AppointmentRecurrence`;
- `ScheduleBlock`;
- `Room`;
- `PatientPackage` e `PackageSession`;
- `TelemedicineRoom`;
- `AppointmentReminder`.

## Consulta

Status: `scheduled`, `confirmed`, `completed`, `missed`, `cancelled`, `rescheduled`.

Modalidades: presencial, online e híbrida. Tipos incluem avaliação, psicoterapia, retorno, orientação, grupo e outro. Origem pode ser manual, recorrência, pacote, remarcação ou agendamento online.

## Regras de negócio

- término deve ser posterior ao início;
- valor da sessão não pode ser negativo;
- duração é recalculada no `save`;
- consultas ativas são agendadas ou confirmadas;
- conflito considera terapeuta, paciente/participantes, sala e bloqueios;
- consulta online não usa sala física;
- sala inativa não pode ser selecionada;
- recorrências suportam semanal, quinzenal, mensal e dias da semana escolhidos;
- sessão avulsa, série e pacote com agendamento automático seguem o mesmo expediente (`working_hours_exceeded`): em dia com expediente próprio ativo, a sessão precisa caber nele; dia sem expediente próprio ativo não impede marcar; sessão que termina em outro dia local fica fora do expediente;
- série com datas fora do expediente é recusada com a lista das datas; com `recurrence_conflict_strategy: "skip"`, só essas datas (e as ocupadas) ficam de fora e a criação devolve `skipped_occurrences`, com `date` e `reason` (`working_hours` ou `conflict`);
- mudar horário ou duração de uma série (escopos `following` e `all`) é recusado com a lista das datas quando alguma sessão alterada fica fora do expediente; editar só notas, valor, sala ou modalidade continua permitido em série que já estava fora dele;
- pagamento integral de transação vinculada pode confirmar consulta agendada;
- telemedicina usa tokens e rota pública específica por papel.

## API

Prefixo oficial `/api/v1/scheduling/`:

- `appointments/`;
- `appointment-recurrences/`;
- `schedule-blocks/`;
- `rooms/`;
- `patient-packages/`;
- `package-sessions/`;
- `telemedicine/`;
- `reminders/`;
- `telemedicine-access/{role}/{token}/`.

ViewSets possuem actions de operação, recorrência e telemedicina. Consulte o schema OpenAPI para métodos e payloads exatos.

## Frontend

`features/agenda` implementa a experiência visual de calendário, modal de consulta e recorrências. O nome da feature e a rota visual `/dashboard/agenda` podem permanecer em português; as chamadas HTTP devem usar `scheduling/`.

## Permissões e segurança

Querysets devem ser filtrados pelo profissional acessível. Tokens de telemedicina são credenciais e não devem aparecer em logs. Notas do agendamento são administrativas e não devem substituir prontuário.

## Testes

Há testes completos de scheduling, telemedicina, performance e teste frontend do calendário via Node test runner.

## Limitações

- a telemedicina depende do LiveKit configurado e ainda não foi validada em staging;
- envio efetivo de lembretes depende de canal/serviço operacional;
- timezones e horário de verão devem ser testados no ambiente final;
- concorrência deve ser validada em PostgreSQL, não apenas SQLite.

[Voltar aos módulos](../README.md)

## Lista de espera e encaixe

- Aba **Agenda → Lista de espera** (`/dashboard/agenda/lista-de-espera`): a equipe põe o paciente com as preferências (profissional ou qualquer um, dias da semana, turno, modalidade e observação interna). Tirar da lista não apaga o histórico de ofertas.
- Quando um horário vaga (sessão cancelada, ou o paciente avisou que não vai / pediu para remarcar), o detalhe da sessão mostra **Encaixar da lista**. O sistema lista quem combina, na ordem de chegada, sem pacientes que já têm sessão no horário.
- **Oferecer vaga** gera um link pessoal (`/comunicacoes/acao/{token}`, propósito `waitlist_offer`), válido até o horário (no máximo 48 h). Se o canal de e-mail estiver ativo, o paciente recebe por e-mail; senão a tela abre o WhatsApp com a mensagem pronta ou copia o link.
- Dá para oferecer a mesma vaga a mais de uma pessoa: fica com ela quem aceitar primeiro. O aceite cria a sessão já confirmada; as outras ofertas do mesmo horário passam a "preenchida por outra pessoa" e essas pessoas continuam na lista. Recusar também mantém a pessoa na lista.
- API: `scheduling/waitlist/` (listar, criar, editar, remover), `scheduling/waitlist/matches/?start_time&end_time&therapist&modality` e `scheduling/waitlist/{id}/offer/`. Mesmas permissões da agenda (`scheduling.view` / `scheduling.manage`); o terapeuta vê só os pedidos dele ou dos próprios pacientes.
- Avisos para terapeuta, dono, admin e recepção saem sem o nome do paciente.
- **Oferta automática** (Configurações → Atendimento e cobrança → Lista de espera; `OrganizationSettings.auto_offer_waitlist`, desligada por padrão; muda com `settings.attendance_manage`): ao cancelar uma sessão que começa daqui a mais de 2 horas, o sistema oferece o horário de uma vez a todos que combinam (dia, turno, profissional e modalidade), com o mesmo profissional, horário, modalidade e valor da sessão cancelada. Fica de fora quem é o próprio paciente da sessão cancelada, quem já tem oferta aberta e quem não tem e-mail; no máximo 10 pessoas por horário. Quem aceitar primeiro leva, como na oferta manual. A equipe recebe um aviso (`waitlist.auto_offered`) com quantas pessoas receberam e quantas combinam mas precisam de oferta à mão. A oferta roda depois do cancelamento gravado e nunca o desfaz. Testes: `apps/scheduling/tests/test_waitlist_auto_offer.py`.
