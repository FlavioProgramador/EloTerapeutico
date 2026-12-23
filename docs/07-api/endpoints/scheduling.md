# Endpoints — Scheduling (Agenda)

Base oficial: `/api/v1/scheduling/`.

O alias `/api/v1/agenda/` foi removido e não faz parte do contrato público.

Routers:

- `appointments/`;
- `appointment-recurrences/`;
- `schedule-blocks/`;
- `rooms/`;
- `patient-packages/`;
- `package-sessions/`;
- `telemedicine/`;
- `reminders/`.

Acesso público específico:

- `telemedicine-access/{role}/{uuid:token}/`.

## Payload mínimo conceitual de consulta

```json
{
  "patient": 101,
  "start_time": "2026-07-15T13:00:00-03:00",
  "end_time": "2026-07-15T13:50:00-03:00",
  "modality": "online",
  "appointment_type": "psychotherapy",
  "session_value": "150.00"
}
```

## Validações

- intervalo positivo;
- ausência de conflito;
- sala ativa e compatível;
- valor não negativo;
- participantes acessíveis;
- recorrência válida.

Actions de confirmação, conclusão, cancelamento, remarcação, recorrência e telemedicina são declaradas nos ViewSets; gere o schema para nomes e payloads exatos.

## Configuração da agenda

`agenda-settings/` (GET, PATCH, PUT) vale para a própria pessoa. PATCH e PUT gravam só o que for enviado:

- `working_hours`: lista por dia (`weekday` de 0, segunda, a 6, domingo; `start_time`, `end_time`, `is_active`), sem repetir dia;
- `session_duration` (15 a 240 minutos), `interval_minutes` (0 a 180) e `minimum_notice_hours` (0 a 720);
- `reminders_enabled` e `reminder_minutes` (30 a 43200);
- `preferences`: visualização, início da semana, faixa de horas e filtros de exibição.

A resposta traz também `working_hours_configured` e `clinic`, com as regras da clínica, só para leitura. Ler exige `scheduling.view`; gravar, `scheduling.manage`.

## Cadastros

- `service-types/`, `insurances/` e `rooms/`: CRUD; `DELETE` responde `{"deactivated": true}` quando o registro está em uso.
- `booking-suggestion/?patient=&service_type=&therapist=`: duração e valor sugeridos.

- `booking-page/` (GET, PATCH), `booking-page/professionals/` (POST) e `booking-page/images/{logo|banner}/`: página pública da clínica.
- Público: `/api/v1/public/booking/{slug}/code/` envia o código; `/images/{logo|banner}/` serve a marca.
- `appointments/{id}/cancel/` aceita `notify_patient` e responde `patient_notified`.

[Voltar à API](../README.md)
