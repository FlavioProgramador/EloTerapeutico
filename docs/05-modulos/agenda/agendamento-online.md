# Agendamento online pelo paciente

A clínica tem uma página pública, `/agendar/<slug-da-organização>`, onde pacientes novos e atuais escolhem um horário livre de um terapeuta e pedem a sessão.

## Como o terapeuta configura

Em Agenda → **Agendamento online**, cada profissional (dono, admin ou terapeuta com vínculo ativo) define:

- **Liga e desliga.** Desligado, o profissional some da página.
- **Modo de confirmação:**
  - *Eu aprovo cada pedido* (padrão): o horário fica reservado até a resposta.
  - *Confirmar sozinho*: a sessão entra direto na agenda.
- **Grade semanal própria:** faixas por dia, mais de uma por dia se quiser. É separada do expediente (`WorkingHours`), que a agenda continua usando.
- **Regras da grade:**
  - duração da sessão;
  - intervalo entre horários;
  - antecedência mínima, em horas;
  - até quantos dias à frente o horário pode ser marcado;
  - modalidades (presencial e/ou online);
  - um texto de apresentação.

## Horários oferecidos

Saem da grade, menos:

- sessões agendadas ou confirmadas do terapeuta, com a folga do intervalo antes e depois;
- bloqueios de agenda ativos;
- pedidos ainda pendentes;
- horários fora da antecedência mínima ou do alcance em dias.

O fuso é o de `PracticeSettings.timezone` do terapeuta.

## Pedido e decisão

- O pedido (`OnlineBookingRequest`) guarda nome, e-mail, telefone e um recado curto. A pessoa precisa autorizar o uso dos dados.
- **Identificação do paciente:**
  - se o e-mail, ou o final do telefone, bate com um paciente da organização, o pedido é ligado a ele;
  - a resposta pública nunca revela se houve correspondência.
- **Confirmar** cria a sessão por `create_appointment`:
  - a criação trava o terapeuta e recusa conflitos;
  - a sessão nasce com origem `online_booking`, valor da ficha do paciente e tipo *Avaliação* quando a pessoa é nova;
  - paciente novo vira pré-cadastro, com origem "Agendamento online".
- **Recusar** libera o horário e aceita um recado opcional.
- **Avisos à pessoa:** ela recebe e-mail de confirmação ou de recusa quando o canal de e-mail está ativo.
  - Com ficha, o e-mail vai para o endereço do cadastro, nunca para o digitado na página, e respeita as preferências do paciente.
  - Sem ficha (recusa de pessoa nova), vai para o e-mail do pedido. Nenhum paciente é criado.
- **Avisos à equipe:** terapeuta e recepção (dono, admin e recepcionista) recebem aviso no sino, sem nome do paciente.
- **Quem vê os pedidos:** o terapeuta vê só os pedidos dele; dono, admin e recepção veem os da organização.

## API

| Método | Rota | Acesso |
|---|---|---|
| GET, PUT | `/api/v1/scheduling/online-booking/profile/` | `scheduling.view` / `scheduling.manage` |
| GET | `/api/v1/scheduling/online-booking/requests/?status=pending` | `scheduling.view` |
| POST | `/api/v1/scheduling/online-booking/requests/<id>/confirm/` | `scheduling.manage` |
| POST | `/api/v1/scheduling/online-booking/requests/<id>/decline/` | `scheduling.manage` |
| GET | `/api/v1/public/booking/<slug>/` | público, 60/min por IP |
| GET | `/api/v1/public/booking/<slug>/<public_id>/slots/?start=AAAA-MM-DD` | público, 60/min por IP |
| POST | `/api/v1/public/booking/<slug>/<public_id>/request/` | público, 5/min e 20/h por IP |

As rotas públicas passam pelo BFF (prefixo liberado `public/booking/`, só da própria origem). O terapeuta aparece na página por `public_id` (UUID), nunca pelo id interno.

## Proteções

- Limite de pedidos por IP e campo-armadilha para robôs: quem preenche o campo escondido recebe "ok" e nada é criado.
- Pedidos simultâneos para o mesmo horário são serializados pelo mesmo cadeado da criação de sessões.
- Nada clínico é pedido na página. O recado avisa para não contar detalhes de saúde.

## Aparência da página pública

- Segue o estilo da landing, com paleta fixa: não acompanha o tema claro ou escuro do app. O CSS fica em `features/agenda/public/booking.css`, com prefixo `bk-`.
- A cor principal da clínica muda o dia e o horário escolhidos, o selo e o ponto dos botões; a secundária, a faixa do topo. As variáveis são `--clinic`, `--on-clinic` e `--clinic-band`; `--brand` é do tema do app e não deve ser usada aqui.
