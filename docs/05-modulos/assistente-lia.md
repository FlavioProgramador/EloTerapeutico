# Lia, a assistente de escrita

A Lia ajuda o terapeuta a escrever: mensagens para pacientes, textos de documentos,
anotações organizadas em tópicos e material psicoeducativo. Tudo o que ela devolve é
um rascunho para revisar. Ela não faz diagnóstico, não sugere CID/DSM, não fala de
medicação e não decide conduta.

Tela: `/dashboard/lia` (menu lateral "Lia"). O card "Organizar com a Lia" do
prontuário abre a tela já na tarefa "Organizar anotações".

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

Outras variáveis: `ASSISTANT_BASE_URL` (outro endpoint compatível),
`ASSISTANT_TIMEOUT_SECONDS` (padrão 40), `ASSISTANT_RATE_LIMIT` (padrão `30/h` por
usuário, aplicado só com `RATELIMIT_ENABLE=True`) e
`ASSISTANT_REQUIRE_PLAN_FEATURE` (padrão `True`: só planos com o recurso "IA").

Os planos gratuitos têm limite de pedidos por minuto e por dia. Quando o limite é
atingido, a Lia mostra "Tente em alguns minutos".

## Histórico de conversas

Cada conversa fica salva e aparece no painel **Histórico** (botão no topo da tela da
Lia), agrupada por data, com busca no título e no conteúdo, opção de renomear e de
apagar. Só a pessoa que conversou vê as próprias conversas, dentro da clínica ativa.

- Título e mensagens são gravados com o mesmo campo criptografado do prontuário
  (`EncryptedTextField`). Por isso a busca acontece no servidor, depois de
  descriptografar, limitada às 300 conversas mais recentes da pessoa.
- Apagar remove a conversa e as mensagens de vez.

## Dados do consultório

Na barra da caixa de texto há uma chave para cada módulo que a pessoa pode ver.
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

## Privacidade

- **Nomes de pacientes nunca vão para o serviço de IA.** No resumo e nas respostas
  eles aparecem como `[P1]`, `[P2]`; a conversa guarda só o vínculo marcador → id do
  paciente (`patient_refs`). Na tela, o Elo troca o marcador pelo nome apenas para
  quem tem acesso àquele paciente; na lista do histórico aparece "[paciente]".
- Antes do envio, o backend remove CPF, telefone e e-mail do texto digitado
  (`redact`), e a tela avisa quantos dados removeu.
- O que o terapeuta digita é enviado como está (fora CPF, telefone e e-mail). A tela
  pede para não escrever nomes de pacientes.
- Os logs registram só provedor e tempo de resposta, nunca o conteúdo ou a chave.
- Atenção ao provedor: planos gratuitos podem usar os dados enviados. Para uso em
  produção com dados reais, prefira um plano sem retenção.

## API

- `GET /api/v1/assistant/status/` → `{name, configured, allowed, provider, tasks[], sources[]}`.
- `POST /api/v1/assistant/chat/` com `{task, message, conversation_id?, sources: [...]}`
  → `{conversation, reply, redactions, task, sources}` (salva no histórico). O formato
  antigo `{task, messages: [{role, content}]}` continua aceito e não salva nada.
- `GET /api/v1/assistant/conversations/?q=` → lista com título, prévia e datas.
- `GET|PATCH|DELETE /api/v1/assistant/conversations/<id>/` → abrir, renomear e apagar. Erros: 400 (entrada), 403 `ASSISTANT_PLAN_REQUIRED`,
  429 (limite), 502 (provedor), 503 `ASSISTANT_NOT_CONFIGURED`.

Tarefas: `mensagem`, `organizar`, `documento`, `psicoeducacao`, `livre`.
