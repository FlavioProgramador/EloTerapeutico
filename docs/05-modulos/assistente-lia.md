# Lia, a assistente do consultório

A Lia ajuda o terapeuta no dia a dia: escreve mensagens, textos de documentos,
anotações organizadas e material psicoeducativo; consulta agenda, financeiro e
outros módulos sob demanda; prepara agendamentos, remarcações, cobranças,
mensagens, documentos de modelo e envios de formulário que o terapeuta confirma; mostra o resumo do dia; e explica como usar o
sistema. Tudo o que ela devolve é rascunho ou proposta para revisar. Ela não faz
diagnóstico, não sugere CID/DSM, não fala de medicação e não decide conduta.

**Quem usa:** dono, admin e terapeuta (`assistant.use`), com plano que inclui IA.

Tela: `/dashboard/lia` (menu lateral "Lia"). O card "Organizar com a Lia" do
prontuário abre a tela já na tarefa "Organizar anotações".

## Mascote

A Lia é um personagem: os dois elos da marca viram os óculos dela
(`components/brand/lia-mascot.tsx`), com quatro humores: por perto, consultando, algo
confirmado e sem pendências. Ela aparece na abertura da tela da Lia, na conversa, no botão
do topo e no canto inferior direito das telas do painel.

- **No canto, só para quem pode usar a Lia agora:** papel com `assistant.use`, plano com IA
  e provedor configurado. Na própria tela da Lia ele não se repete.
- **Dá para desligar** em Configurações → Aparência. A escolha fica no navegador
  (`localStorage`, chave `elo:lia-mascote`).
- Com "reduzir movimento" ligado no sistema, o mascote fica parado.

## Mini chat

Clicar no mascote abre uma conversa pequena sobre a tela atual, com perguntas prontas do
módulo. É a mesma conversa da tela da Lia: mesmo envio, mesmas permissões, mesmos cartões
com **Confirmar** e **Descartar**, e fica no Histórico. O botão de ampliar abre a conversa
inteira (`/dashboard/lia?conversa=<id>`).

- **O que o servidor recebe da tela:** só uma chave de uma lista fixa (`SCREENS`, em
  `services/assistant.py`), que vira uma frase no pedido. O conteúdo da tela, o endereço e o
  paciente aberto **não** são enviados. Chave desconhecida é ignorada.
- **No prontuário**, a Lia avisa que não lê o conteúdo.
- Perguntas que dependem de um módulo só aparecem para quem pode consultá-lo.
- Trocar de clínica começa outra conversa. No celular, ela ocupa a tela e fecha ao navegar.
- O botão "Dados: 7 de 7" deixa escolher o que ela consulta, como na tela da Lia.
- Teclado: o foco vai para a caixa de texto ao abrir; `Esc` fecha e devolve o foco ao mascote.
  No celular, o `Tab` não sai da conversa.
- Ampliar espera a resposta terminar, porque sair da página interrompe o que ainda não foi salvo.
- Cada mensagem conta no mesmo limite de uso (`ASSISTANT_RATE_LIMIT`).

Código: `features/assistant/companion/`.

## Como ativar com uma API gratuita

A Lia usa qualquer API compatível com a da OpenAI (`/chat/completions`). Basta
preencher no `backend/.env` e reiniciar o backend:

| Provedor | `ASSISTANT_PROVIDER` | Onde criar a chave | Modelo padrão |
| --- | --- | --- | --- |
| Groq (recomendado) | `groq` | console.groq.com → API Keys | `llama-3.3-70b-versatile` |
| Google Gemini | `gemini` | aistudio.google.com → Get API key | `gemini-2.5-flash` |
| OpenRouter | `openrouter` | openrouter.ai → Keys | `nvidia/nemotron-3-ultra-550b-a55b:free` |

```env
ASSISTANT_PROVIDER=groq
ASSISTANT_API_KEY=<sua chave>
# opcional: outro modelo do mesmo provedor
ASSISTANT_MODEL=
```

Modelos gratuitos da OpenRouter ficam congestionados com frequência. Para isso existe
`ASSISTANT_FALLBACK_MODELS` (só OpenRouter): até dois modelos reserva, separados por
vírgula, que a própria OpenRouter tenta quando o principal não responde. Exemplo:

```env
ASSISTANT_PROVIDER=openrouter
ASSISTANT_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
ASSISTANT_FALLBACK_MODELS=google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free
```

A lista de modelos gratuitos muda; confira em openrouter.ai/models filtrando por "free".
Se a OpenRouter responder "User not found" (401) com uma chave válida, gere uma chave
nova na conta.

Outras variáveis: `ASSISTANT_TOOLS_ENABLED` (padrão `True`: consultas sob demanda e
ações com confirmação), `ASSISTANT_STREAMING` (padrão `True`: resposta em tempo
real), `ASSISTANT_BASE_URL` (outro endpoint compatível),
`ASSISTANT_TIMEOUT_SECONDS` (padrão 40), `ASSISTANT_MAX_TOKENS` (padrão 4000 por
resposta, incluindo o raciocínio do modelo), `ASSISTANT_RATE_LIMIT` (padrão `30/h` por
usuário, aplicado só com `RATELIMIT_ENABLE=True`) e
`ASSISTANT_REQUIRE_PLAN_FEATURE` (padrão `True`: só planos com o recurso "IA"). Os
preços do custo estimado estão em "Painel de uso".

Os planos gratuitos têm limite de pedidos por minuto e por dia. Quando o limite é
atingido, a Lia mostra "Tente em alguns minutos".

### Qual modelo usar

As consultas e as ações dependem de um modelo que aceite **ferramentas** (*tool
calling*). Se o modelo configurado não aceitar, a Lia percebe sozinha e responde só
com o resumo fixo de dados, sem consultas nem cartões de ação. Modelos gratuitos
costumam ser lentos e instáveis; para uso diário, um modelo pago barato com suporte a
ferramentas (Groq, Gemini ou OpenRouter em plano pago) dá respostas mais rápidas e
consultas mais confiáveis. Em produção com dados reais, prefira um plano sem retenção
de dados.

## Consultas sob demanda

Além do resumo fixo (abaixo), a Lia chama ferramentas quando a pergunta pede algo
específico: outro período, um paciente, uma comparação. Cada ferramenta respeita a
mesma permissão da tela e só aparece se a chave do módulo estiver ligada.

| Ferramenta | Para quê | Permissão |
| --- | --- | --- |
| `buscar_paciente` | achar o marcador `[Pn]` pelo nome | `patients.view` |
| `listar_sessoes` | sessões de um período, com id | `scheduling.view` |
| `sessoes_sem_desfecho` | sessões dos últimos 30 dias que passaram sem realizada nem falta, com id | `scheduling.view` |
| `horarios_livres` | horários livres em até 14 dias, já sem expediente fechado, feriado, bloqueio e sessão, e quem da lista de espera combina e não tem sessão no horário (sem as observações da lista). Com um paciente, vale a agenda de quem o atende. O terapeuta só vê a própria agenda | `scheduling.view` |
| `comparecimento` | sessões por situação e taxa de comparecimento | `scheduling.view` |
| `resumo_semanal` | números da última semana completa comparados com a anterior, e o que ainda vem na semana atual (o recebido só entra com a chave do financeiro ligada) | `scheduling.view` |
| `resumo_financeiro` | recebido, despesas, a receber, a pagar e vencido de um período | `finances.view` |
| `listar_cobrancas` | cobranças abertas, vencidas ou pagas, com id | `finances.view` |
| `sessoes_sem_cobranca` | sessões realizadas sem lançamento, com valor (padrão: 90 dias). As de pacote ficam de fora, porque o pacote já tem a cobrança dele | `finances.view` |
| `historico_paciente` | sessões, próxima sessão, valores em aberto e formulários pendentes (sem dado clínico) | `patients.view` |
| `pacientes_sem_retorno` | ativos sem sessão há N dias | `patients.view` |
| `formularios_pendentes` | formulários enviados sem resposta (paciente, há quantos dias, se o link vale, se há e-mail) e quantas respostas novas esperam revisão; nunca o conteúdo das respostas. Usa o recorte do painel de respostas (só pacientes cujo prontuário a pessoa abre) | `forms.view` |
| `documentos_pendentes` | documentos emitidos que pedem atenção: rascunhos sem PDF, PDFs não enviados e enviados que o paciente não baixou (com data, se o link venceu e se há e-mail); nunca o texto do documento. Usa o recorte da aba Emitidos | `documents.view` |
| `ajuda_sistema` | artigos do Suporte (`apps/support/content.py`) | — |

O resultado volta para a Lia com pacientes como `[Pn]`. Código:
`apps/assistant/services/tools/` (um arquivo por área; `registry.py` reúne todas).

## Ações com confirmação

A Lia **não executa nada**. As ferramentas `propor_agendamento`, `propor_remarcacao`,
`propor_cancelamento`, `propor_desfecho_sessoes`, `propor_bloqueio`, `propor_cobranca`,
`propor_cobrancas_sessoes`, `propor_pagamento`, `propor_mensagem`,
`propor_lembretes_pagamento`, `propor_documento`,
`propor_formulario`, `propor_lembrete_formulario`, `propor_formulario_novo`,
`propor_envio_documento` e `propor_modelo_documento`
(permissões `scheduling.manage`, `finances.manage`, `communications.manage`,
`documents.manage` e `forms.manage`) só montam uma
proposta: um resumo e os dados no formato da rota da tela. Na conversa aparece um
cartão com **Confirmar** e **Descartar**; na mensagem, o texto pode ser editado antes.

Ao confirmar, a própria tela chama a rota de sempre (`scheduling/appointments/`,
`.../reschedule/`, `.../cancel/`, `finances/`, `communications/`, `documents/generated/`,
`documents/generated/<id>/send-email/`, `forms/patients/<id>/` e `.../<envio>/email/`), com as permissões,
validações (conflito de horário, por exemplo) e auditoria dela. Depois a tela registra
o desfecho no histórico (`done` ou `dismissed`), só para a conversa lembrar. A
proposta já avisa quando o horário escolhido conflita com outra sessão.

**Desfecho das sessões.** `propor_desfecho_sessoes` monta um cartão com uma linha por sessão
passada e os botões **Realizada** e **Falta**. A Lia só preenche o que o terapeuta disse; o
resto vem em branco, e em branco não muda nada. Ao confirmar, a tela chama
`scheduling/appointments/<id>/complete/` ou `.../mark-no-show/`, uma por vez. As que falharem
continuam no cartão, com o motivo. O cartão lembra que o registro não tem volta, que
"realizada" gera a cobrança se ainda não houver e que "falta" segue a política da clínica. O
histórico guarda o que a pessoa marcou e o que já foi registrado, inclusive quando só parte deu
certo. Cabem 30 sessões por cartão; se houver mais, ele avisa.

**Bloqueio da agenda.** `propor_bloqueio` cobre dias inteiros (até 60) ou parte de um dia, com
motivo. As sessões já marcadas no período aparecem no cartão e **não** são canceladas. Ao
confirmar, a tela chama `scheduling/schedule-blocks/`; se surgir uma sessão depois da
proposta, a rota recusa em vez de bloquear por cima. O terapeuta só bloqueia a própria agenda.

**Cobrança das sessões.** `propor_cobrancas_sessoes` junta até 50 sessões realizadas sem
cobrança em um cartão, com data e valor de cada uma e o total. Sessão sem valor definido fica de fora, com
aviso. Ao confirmar, a tela chama `finances/generate-monthly-charges/`, que pula as que já
tiverem ganhado cobrança.

**Pagamento recebido.** `propor_pagamento` registra o que já foi pago, inteiro ou em parte, com
forma e data; não cobra nem movimenta dinheiro. Se o terapeuta não disse a forma, a Lia
pergunta. Ao confirmar, a tela chama `finances/<id>/pay/`.

**Lembretes de pagamento.** `propor_lembretes_pagamento` monta de uma vez um cartão por
paciente com cobrança vencida, somando as dele. O texto e os valores vêm do sistema, não
do modelo, e a ferramenta exige também `finances.view`. Com duas ou mais mensagens
pendentes, a tela mostra **Enviar todas por e-mail** (um pedido por paciente, na rota de
sempre; quem falhar continua pendente, com o motivo) e **Abrir a próxima no WhatsApp**,
uma conversa por vez, porque nesse canal quem envia é a pessoa, pelo celular.

**Documento de modelo.** A Lia acha o modelo ativo do próprio terapeuta pelo nome (sem
acento, parcial); se não achar ou houver mais de um, devolve a lista e pergunta. Ao
confirmar, nasce só um **rascunho** com os dados do cadastro: o texto é revisado em
Documentos antes de gerar o PDF. A Lia não escreve conteúdo clínico no documento.

**Formulário.** Vale para os formulários ativos da clínica e os modelos prontos que a
pessoa pode enviar (os mesmos da tela do paciente). Pelo canal **e-mail**, vai para o
endereço do cadastro (sem e-mail no cadastro, a Lia propõe o link). Pelo canal
**link**, o cartão mostra o link e copia para a área de transferência; o link não é
guardado no histórico da conversa, porque dá acesso ao formulário do paciente.

**Lembrete de formulário.** Depois de `formularios_pendentes`, a Lia pode propor
reenviar por e-mail um envio que ainda não voltou (com mais de um pendente, pergunta
qual). Ao confirmar, a tela chama `forms/patients/<id>/<envio>/email/`, que emite um
link novo de 7 dias e recusa envio já respondido ou cancelado. Sem e-mail no cadastro,
a Lia sugere copiar um link novo no painel de respostas.

**Formulário novo pela descrição.** `propor_formulario_novo` transforma o que o
terapeuta descreveu em nome, categoria e perguntas (texto, data, número, escolhas,
escala de 0 a 10 e títulos de seção; até 40). O backend normaliza e confere o rascunho
(tipo válido, ao menos duas opções nas perguntas de escolha). Ao confirmar, **nada é
salvo**: o rascunho vai para o `sessionStorage` da aba e a tela de Formulários abre o
editor preenchido (`/dashboard/formularios?rascunho=lia`). O formulário só nasce quando
o terapeuta revisa e salva no editor; fechar descarta o rascunho. A Lia é orientada a
escrever perguntas neutras, sem pontuação diagnóstica, e a não reproduzir escalas
validadas (elas estão na biblioteca de modelos).

**Envio de documento.** Depois de `documentos_pendentes`, a Lia pode propor enviar por
e-mail um documento com PDF já gerado (com mais de um, pergunta qual, pelo título ou
número). Ao confirmar, a tela chama `documents/generated/<id>/send-email/`, o mesmo
envio da aba Emitidos (link pessoal de 72 horas). Sem e-mail no cadastro, a Lia sugere
copiar o link na aba Emitidos.

**Modelo de documento pela descrição.** `propor_modelo_documento` escreve o texto de um
modelo (declaração, contrato terapêutico, termo, recibo...) em Markdown, com os campos
automáticos de Documentos e colchetes no que o terapeuta precisa completar. O backend
confere os campos com a mesma validação do editor e devolve a lista dos aceitos quando
há um desconhecido. Como no formulário, **nada é salvo**: o texto vai para o
`sessionStorage` e a aba Modelos abre o editor preenchido
(`/dashboard/documentos?tab=templates&rascunho=lia`). A Lia é orientada a não incluir
diagnóstico, CID nem regra ou valor que o terapeuta não disse.

O histórico enviado à IA anota as propostas de cada resposta. Se o modelo copiar essa
nota no texto, ela é retirada antes de salvar e mostrar.

## Sugestões do dia

Na abertura da Lia aparecem até três sugestões (o resto fica em "Ver mais"), cada uma com o
motivo, um botão de ação e "Hoje não". São calculadas no banco, **sem IA**, com as mesmas
permissões das telas, e não contam no limite de uso. O botão leva o pedido para a conversa
ou, quando a Lia não ajuda naquilo, direto para a tela.

| Chave | Quando aparece | Permissão |
| --- | --- | --- |
| `unconfirmed` | sessões sem confirmação nas próximas 48h | `scheduling.view` |
| `unclosed` | sessões dos últimos 30 dias sem realizada nem falta | `scheduling.view` |
| `unbilled` | sessões realizadas nos últimos 90 dias sem cobrança | `finances.view` |
| `overdue` | cobranças vencidas | `finances.view` |
| `failed_messages` | mensagens que falharam nos últimos 7 dias | `communications.view` |
| `forms` | formulários respondidos para revisar | `forms.view` |
| `birthdays` | aniversário de paciente ativo hoje | `patients.view` |
| `absent` | pacientes ativos sem sessão há 30 dias | `patients.view` e `scheduling.view` |
| `waitlist` | há pessoas aguardando na lista de espera | `scheduling.manage` |
| `no_reminders` | há sessões futuras e nenhum lembrete de sessão (`appointment.reminder_due`) ligado | `communications.manage` e `scheduling.view` |
| `no_email` | pacientes ativos sem e-mail próprio nem do responsável | `patients.update` |

A ordem da tabela é a prioridade. Na tela a que a sugestão pertence, ela também aparece em
um balão ao lado do mascote e no começo do mini chat. Fechar o balão não tira a sugestão da
tela da Lia. Dispensar não é resolver: com tudo dispensado, a tela diz quantas ficaram para
depois e oferece "Mostrar de novo". "Hoje não" e o balão fechado ficam no navegador (`elo:lia-sugestoes`), só com a
chave da sugestão, e valem para aquele dia, clínica e pessoa.

A abertura também mostra as sessões de hoje. Código: `services/suggestions.py` (uma função
por regra, na lista `RULES`), `services/briefing.py` e `features/assistant/suggestions.ts`.

## Resumo da semana

A aba "Semana", ao lado de "Hoje", mostra a última semana completa (segunda a
domingo): sessões realizadas, faltas, canceladas e comparecimento; recebido; pacientes
novos; formulários respondidos. Sessões realizadas e recebido trazem a variação sobre
a semana anterior. Embaixo, quantas sessões ainda vêm na semana atual e quantas estão
sem confirmação. Também é calculado no banco, **sem IA**: cada bloco só aparece para
quem tem a permissão correspondente, e não há nome de paciente. "Pedir análise à Lia"
leva a pergunta para a conversa, onde a Lia usa a ferramenta `resumo_semanal` (os
mesmos números). Código: `services/weekly.py`.

## Rascunho de evolução

No editor de evolução, "Organizar com a Lia" pega o que está escrito e devolve um
rascunho em quatro seções (relato e temas, intervenções e manejo, observações do
terapeuta, encaminhamentos e próximos passos). A Lia **só reorganiza**: não acrescenta
fato, hipótese, diagnóstico, CID nem conduta; seção sem nada nas anotações recebe
"Não registrado nas anotações.".

- **Desligado por padrão.** Só o dono da clínica liga, em Configurações → Lia e IA,
  depois de ler o aviso e confirmar. O campo `ai_clinical_drafts_enabled` de
  `OrganizationSettings` fica fora da rota geral de configurações.
- **Quem usa:** quem pode escrever no prontuário do paciente (`records.create` e
  acesso ao paciente). A recepção e os papéis administrativos não usam.
- **O que sai:** só as anotações, sem nome de pacientes (viram `[P1]`, `[P2]`), CPF,
  e-mail e telefone. O gênero do paciente não sai; é usado só depois, para o texto
  dizer "a paciente" ou "o paciente".
- **Revisão obrigatória:** o rascunho aparece para conferir, com aviso; só entra no
  editor depois de marcar "Li e conferi". Nada é salvo: a evolução continua sendo
  salva pelo botão de sempre.
- **Registro:** cada envio grava uma auditoria `EXPORT` no paciente, sem o conteúdo.
  Ligar e desligar gravam `UPDATE` na clínica. Anotações e rascunho não vão para log
  nem para o histórico de conversas.
- **Limites:** de 20 a 6000 caracteres e o mesmo limite por hora da Lia
  (`ASSISTANT_RATE_LIMIT`).

Código: `services/evolution_draft.py` e `api/clinical_draft_views.py`.

## Resumo de anamnese

No painel de respostas dos formulários e na aba Formulários do prontuário, "Resumir com a Lia" transforma uma anamnese respondida pelo paciente num resumo para ler antes da primeira sessão, em quatro seções (motivo da procura, histórico e contexto relatados, rotina, saúde e hábitos relatados, o que espera da terapia). A Lia **só reorganiza** o que o paciente respondeu, atribuindo tudo a ele: não interpreta, não levanta hipótese, diagnóstico, CID, risco nem conduta, e não sugere temas.

- **Mesma chave do rascunho de evolução** (`ai_clinical_drafts_enabled`). Em Configurações → Lia e IA ela passou a se chamar "Rascunhos clínicos com a Lia" e o aviso diz que respostas de anamnese também saem para o provedor.
- **Quem usa:** quem acessa o prontuário do paciente (`records.view`). Só para respostas enviadas; escalas ficam de fora porque já têm pontuação.
- **O que sai:** as perguntas e respostas, sem nome de pacientes (viram `[P1]`), CPF, e-mail e telefone. O gênero do paciente não sai.
- **Sem IA:** a lista de perguntas sem resposta é montada pelo sistema.
- **Revisão obrigatória:** o resumo só pode ser copiado depois de marcar "Li e conferi". Nada é salvo nem muda o status da resposta.
- **Registro:** cada envio grava auditoria `EXPORT` no paciente, sem o conteúdo, e conta no painel de uso como `resumo_anamnese`. O rascunho de evolução passou a contar como `rascunho_evolucao`.

Código: `services/anamnesis_summary.py` e `api/clinical_draft_views.py`.

## Resposta em tempo real

`POST /api/v1/assistant/chat/stream/` devolve *Server-Sent Events*: `status` (o que
está consultando), `delta` (pedaços do texto), `reset` (descarta o texto da rodada),
`names` (marcadores que a pessoa pode ver, para a tela trocar pelo nome) e `done`
(conversa salva, resposta, propostas). Falha do provedor no meio chega como `error`,
com `detail` e `status`. O BFF repassa o fluxo sem acumular
(`backendResponseToNext`). Com `ASSISTANT_STREAMING=False` a resposta chega inteira.

## Histórico de conversas

Cada conversa fica salva e aparece no painel **Histórico** (botão no topo da tela da
Lia), agrupada por data, com busca no título e no conteúdo, opção de renomear e de
apagar. Só a pessoa que conversou vê as próprias conversas, dentro da clínica ativa.

- Título e mensagens são gravados com o mesmo campo criptografado do prontuário
  (`EncryptedTextField`). Por isso a busca acontece no servidor, depois de
  descriptografar, limitada às 300 conversas mais recentes da pessoa.
- Apagar remove a conversa e as mensagens de vez.
- Cada mensagem vai até 6000 caracteres: a tela não deixa passar disso e a API ignora o
  excedente sem avisar.
- A cada pedido, a Lia relê só as últimas 12 mensagens da conversa. Numa conversa longa,
  repita o que for importante.

## Dados do consultório

O botão "Dados: 7 de 7", na caixa de texto, abre uma chave para cada módulo que a pessoa pode ver.
Ligadas, a Lia recebe um resumo para responder perguntas como "como está minha
semana?", "quem está com pagamento vencido?" ou "quais formulários estão sem resposta?".

| Fonte | O que entra | Permissão exigida |
| --- | --- | --- |
| Agenda | sessões dos próximos 30 dias (horário, situação, modalidade), quantas sem confirmação e o resumo dos últimos 30 dias por situação | `scheduling.view` |
| Financeiro | mês atual e os dois anteriores (recebido, despesas, a receber, a pagar, vencido), mensalidades ativas e cobranças em aberto que vencem em até 30 dias | `finances.view` |
| Pacientes | ativos, total, novos no mês e aniversariantes | `patients.view` |
| Relatórios | últimos 90 dias: comparecimento, cancelamentos, faltas, evolução mensal, horário mais procurado e risco de evasão | `reports.view` |
| Documentos | últimos 60 dias por situação e rascunhos sem PDF (tipo do modelo, paciente e data; nunca o conteúdo) | `documents.view` |
| Comunicações | últimos 30 dias por situação e canal, envios agendados, falhas e automações ativas (nunca o texto das mensagens) | `communications.view` |
| Formulários | enviados sem resposta e respondidos aguardando revisão (nome do formulário, paciente e data; nunca as respostas) | `forms.view` |

- Cada fonte usa o mesmo recorte da tela correspondente: clínica ativa e, para o
  papel terapeuta, só os próprios atendimentos e pacientes. A recepção, por exemplo,
  não vê a chave Financeiro.
- **Prontuário, evoluções e qualquer dado clínico nunca entram.**
- Código: `apps/assistant/services/context.py`.

## Painel de uso

Em `/dashboard/lia/uso` (botão **Uso** no topo da Lia), só números, nunca conversas:

- **Cada pessoa** vê o próprio uso no período (7, 30 ou 90 dias): mensagens, chamadas
  à IA, falhas, tokens, custo estimado e quanto já usou do limite
  (`ASSISTANT_RATE_LIMIT`).
- **Dono e admin** (`organization.manage_settings`) veem também a clínica inteira:
  totais, mensagens por dia, tabela por pessoa e por modelo, e as falhas com o nome
  de quem pediu.
- Cada chamada ao provedor grava uma linha em `AssistantUsage` (provedor, modelo,
  situação, motivo curto da falha, tokens informados pelo provedor e tempo), nunca o
  texto. Uma mensagem pode gerar várias chamadas por causa das consultas sob demanda;
  elas compartilham o mesmo `request`. Falha ao gravar nunca derruba a resposta.
- O custo é **estimado** pelos tokens com `ASSISTANT_PRICE_INPUT_PER_MTOK` e
  `ASSISTANT_PRICE_OUTPUT_PER_MTOK` (moeda em `ASSISTANT_PRICE_CURRENCY`, padrão
  `USD`). Sem preço configurado, o painel mostra "sem preço configurado". Chamadas em
  que o provedor não informou tokens são contadas à parte.
- Código: `apps/assistant/services/usage.py` (registro) e `usage_report.py` (painel).

## Privacidade

- **Nomes de pacientes reconhecidos não vão para o serviço de IA.** No resumo e nas
  consultas eles aparecem como `[P1]`, `[P2]`; a conversa guarda só o vínculo marcador → id do
  paciente (`patient_refs`). Na tela, o Elo troca o marcador pelo nome apenas para
  quem tem acesso àquele paciente; na lista do histórico aparece "[paciente]".
- Antes do envio, o backend remove CPF, telefone e e-mail do texto digitado
  (`redact`), e a tela avisa quantos dados removeu.
- Nomes de pacientes digitados pelo terapeuta também viram marcadores antes do envio:
  nome completo, nome social, primeiro + último nome e o primeiro nome sozinho, com
  inicial maiúscula, quando só um paciente ativo tem esse nome. O histórico guarda o
  texto já com marcadores.
- **O que ainda pode sair com nome:** só são reconhecidos os pacientes que a pessoa pode
  ver. Saem como foram digitados o nome de um paciente de outro terapeuta, o escrito
  diferente do cadastro, o de quem não é paciente (familiares, por exemplo) e o primeiro
  nome sozinho repetido entre pacientes ativos ou em minúsculas.
- Os logs registram só provedor e tempo de resposta, nunca o conteúdo ou a chave.
- Atenção ao provedor: planos gratuitos podem usar os dados enviados. Para uso em
  produção com dados reais, prefira um plano sem retenção.

## API

- `GET /api/v1/assistant/status/` → `{name, configured, allowed, role_allowed, provider, tasks[], sources[], streaming, tools}`.
- `POST /api/v1/assistant/chat/` com `{task, message, conversation_id?, sources: [...], screen?}`
  → `{conversation, reply, redactions, task, sources}` (salva no histórico). Uma lista
  `messages` é recusada com 400: ela iria ao provedor sem trocar os nomes de pacientes.
- `GET /api/v1/assistant/conversations/?q=` → lista com título, prévia e datas.
- `POST /api/v1/assistant/chat/stream/` → mesma entrada do chat, resposta em eventos
  (ver "Resposta em tempo real"). Entrada inválida volta 400 antes do fluxo.
- O `chat/` (JSON) também devolve `message_id` e `actions[]`.
- `GET /api/v1/assistant/briefing/` → `{date, today[], alerts[]}`; cada alerta é uma sugestão `{key, tone, screen, title, reason, action, href, prompt}`.
- `GET /api/v1/assistant/usage/?days=30` → `{days, provider, price, limit{max, period,
  used}, mine, failures[], clinic}`; `clinic` só para dono e admin; `days` vai de 1 a 90.
- `GET /api/v1/assistant/weekly/` → `{week, sessions, finances, patients, forms, current}`; blocos sem permissão vêm `null`.
- `GET|PATCH /api/v1/assistant/clinical-drafts/` → `{enabled, can_manage, available}`; o `PATCH {enabled}` é só do dono.
- `POST /api/v1/assistant/evolution-draft/` `{patient, notes}` → `{draft, redactions, other_patients, review_required}`; nada é salvo.
- `POST /api/v1/assistant/anamnesis-summary/` `{submission}` → `{summary, redactions, other_patients, unanswered[], review_required}`; nada é salvo.
- `POST /api/v1/assistant/conversations/<id>/messages/<message_id>/actions/<action_id>/`
  com `{status: "done"|"dismissed"|"failed", result?}` → registra o desfecho. No cartão de sessões, `result` leva `outcomes` (`{<id>: "completed"|"missed"}`) e `registered` (ids já registrados); só nele `status: "proposed"` é aceito, para guardar o andamento.
- `GET|PATCH|DELETE /api/v1/assistant/conversations/<id>/` → abrir (com `actions` em
  cada mensagem), renomear e apagar. Erros: 400 (entrada), 403 `ASSISTANT_PLAN_REQUIRED`
  ou `CLINICAL_DRAFTS_DISABLED` (rascunhos clínicos desligados),
  429 (limite), 502 (provedor), 503 `ASSISTANT_NOT_CONFIGURED`.

Tarefas: `mensagem`, `organizar`, `documento`, `psicoeducacao`, `relatorio`, `livre`.
