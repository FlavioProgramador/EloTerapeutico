# Calendários externos (Google Agenda, Outlook, iCloud)

A aba **Agenda → Calendários** liga a agenda do Elo aos calendários do terapeuta por **links iCal**, sem login em contas de terceiros.

## Ida: sessões no Google ou Outlook

- "Criar link do calendário" gera um link secreto `…/api/v1/public/calendar/<token>.ics`, que o Google Agenda ("Outras agendas → Do URL") ou o Outlook ("Assinar da Web") assinam.
- O feed traz as sessões **agendadas ou confirmadas** de 30 dias atrás até 180 dias à frente.
- **O que vai no evento:** o título é "Sessão · C.F." (só as iniciais do paciente), com " (online)" quando é o caso, e a descrição é "Detalhes no Elo". Nada clínico, nem o nome completo, vai para o serviço de calendário.
- **O link é a credencial.** Só o hash fica pesquisável e o token é guardado criptografado. "Gerar novo link" invalida o anterior, e "Desligar" tira o feed do ar.
- **Acesso:** o feed é chamado direto no backend (não passa pelo BFF), com limite de 120 acessos por hora por link. Em produção, o link usa `BACKEND_PUBLIC_URL`.
- **Atualização:** o Google atualiza assinaturas a cada algumas horas; o Outlook, com mais frequência.

## Volta: horários ocupados da agenda pessoal

- O terapeuta cola o **endereço secreto em formato iCal** da agenda pessoal (Google: Configurações → sua agenda; Outlook: Calendários compartilhados → Publicar).
- O Elo guarda **só os horários ocupados**, como bloqueios de agenda (`ScheduleBlock` com `calendar_sync`), sem títulos nem descrições. A agenda, a checagem de conflito e o agendamento online já respeitam esses bloqueios.
- **O que conta como ocupado:**
  - eventos com horário;
  - eventos repetidos (RRULE), já expandidos, respeitando EXDATE e as alterações de uma ocorrência;
  - eventos marcados como "livre" e cancelados ficam de fora;
  - eventos de dia inteiro (feriados, aniversários) só contam se vierem marcados como ocupados.
- **Atualização:** a cada 30 minutos (Celery beat `CALENDAR_IMPORT_INTERVAL_SECONDS`; em desenvolvimento, `process_communications --automations-every`), com o botão "Atualizar agora" para forçar. Cada importação troca só os bloqueios importados; os criados à mão ficam.
- **Desconectar** apaga o endereço e os bloqueios importados.

### Proteções da busca

O servidor só baixa:

- **HTTPS** em `calendar.google.com`, `outlook.office365.com`, `outlook.live.com`, `outlook.office.com` e `*.icloud.com`;
- **sem** usuário/senha na URL e **sem** porta fora da 443;
- **sem** redirecionamento para fora desses domínios;
- até **3 MB**, com **10 s** de tempo limite.

Isso impede usar a importação para o servidor acessar endereços internos (SSRF). Se a leitura falha, os bloqueios anteriores ficam e a tela mostra o motivo.

| Rota | Uso |
|---|---|
| `GET/POST /api/v1/scheduling/calendar-sync/` | Estado e ações (`enable_feed`, `rotate_feed`, `disable_feed`, `set_import`, `sync_import`, `disable_import`). Só para quem atende |
| `GET /api/v1/public/calendar/<token>.ics` | Feed do calendário (link secreto) |
