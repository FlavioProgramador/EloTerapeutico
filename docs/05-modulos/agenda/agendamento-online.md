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
| POST | `/api/v1/public/booking/<slug>/<public_id>/interest/` | público, 5/min e 20/h por IP |
| GET | `/api/v1/public/booking/<slug>/<public_id>/photo/` | público, só com perfil público |
| GET, DELETE | `/api/v1/scheduling/online-booking/interests/` | `scheduling.view` (remover só tira da lista) |

As rotas públicas passam pelo BFF (prefixo liberado `public/booking/`, só da própria origem). O terapeuta aparece na página por `public_id` (UUID), nunca pelo id interno.

## Proteções

- Limite de pedidos por IP e campo-armadilha para robôs: quem preenche o campo escondido recebe "ok" e nada é criado.
- Pedidos simultâneos para o mesmo horário são serializados pelo mesmo cadeado da criação de sessões.
- Nada clínico é pedido na página. O recado avisa para não contar detalhes de saúde.

## Aparência da página pública

- Segue o estilo da landing, com paleta fixa: não acompanha o tema claro ou escuro do app. O CSS fica em `features/agenda/public/booking.css`, com prefixo `bk-`.
- A cor principal da clínica muda o dia e o horário escolhidos, o selo e o ponto dos botões; a secundária, a faixa do topo. As variáveis são `--clinic`, `--on-clinic` e `--clinic-band`; `--brand` é do tema do app e não deve ser usada aqui.

## O que mais a página mostra

Tudo desligado por padrão; quem decide é a clínica ou o profissional.

- **Contato** (`ClinicBookingPage.show_contact`): telefone da organização e endereço de Dados da clínica. Celular vira botão de WhatsApp; fixo, "Ligar". Fica desligado porque quem atende sozinho costuma usar os dados pessoais.
- **Valor** (`show_price`): o valor de referência do profissional (`ProfessionalProfile.default_session_value`, ou o do usuário). Paciente novo criado pela página passa a nascer com esse valor, em vez de R$ 0.
- **Perfil do profissional** (`ProfessionalProfile.is_public`, editado em Agenda → Agendamento online): título, conselho, até 6 temas, apresentação e a foto do usuário. Desligado, aparece só o nome.
- **Perguntas frequentes** (`faq`): até 8, pergunta até 120 letras e resposta até 600.
- **Próximo horário:** semana sem vaga traz `next` em `/slots/`, o primeiro horário livre dentro do alcance da agenda.
- **Salvar na agenda:** Google Agenda por link e arquivo `.ics` gerado no navegador.
- **Sessão online:** aviso de que não precisa instalar nada.
- **QR Code** do link nas Configurações, em PNG ou SVG, gerado no navegador (`qrcode-generator`).

## Aviso de vaga

- Quem não acha horário deixa nome, e-mail, telefone opcional e o período (`OnlineBookingInterest`). Pedir de novo só atualiza o pedido existente, e a resposta pública é sempre a mesma.
- Quando uma sessão futura do profissional é cancelada, quem combina com o período e a modalidade recebe **um** e-mail com o link da página e sai da lista. O e-mail vai para o endereço do pedido, sem criar paciente.
- A equipe vê a lista em Agenda → Agendamento online, com o mesmo isolamento dos pedidos.

## Depois de marcar

- O e-mail de confirmação traz um link pessoal para confirmar presença, cancelar ou pedir outro horário (o mesmo de `/comunicacoes/acao/<token>`). A equipe é avisada e decide.
- **Lembrete por WhatsApp:** a opção só aparece com o WhatsApp da clínica conectado. Vale só para ficha nova: a preferência de quem já é paciente não muda pela página.

## Relatório

Em Relatórios → Agendamento online, para o período escolhido:

- **Visitas:** cada abertura da página ligada conta (`BookingPageVisit`). O visitante é um resumo de IP e navegador misturado com a data, sem guardar nenhum dos dois; a mesma pessoa não é seguida de um dia para o outro. A contagem começa quando esta versão entra no ar.
- **Pedidos** por situação (aprovados, aguardando, recusados), **conversão** (pedidos sobre visitantes, até 100%) e **tempo de resposta** (média de quem decidiu à mão).
- O relatório aparece quando a página está ligada e há profissional com agenda aberta, ou quando houve pedido no período. Quem vê só os próprios números vê só os próprios pedidos.
