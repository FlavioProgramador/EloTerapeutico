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

## Privacidade

- Nada é enviado automaticamente: só o texto que o terapeuta escreve na tela.
- Antes do envio, o backend remove CPF, telefone e e-mail do texto
  (`apps/assistant/services/assistant.py`, função `redact`), e a tela avisa quantos
  dados removeu.
- A conversa não é salva no banco. Os logs registram só provedor e tempo de
  resposta, nunca o conteúdo ou a chave.
- A tela pede para não escrever o nome do paciente.
- Atenção ao provedor: o plano gratuito do Google Gemini pode usar os dados para
  melhorar os produtos do Google. Groq e OpenRouter variam por modelo; leia os termos
  antes de usar em produção e prefira planos pagos sem retenção para dados clínicos.

## API

- `GET /api/v1/assistant/status/` → `{name, configured, allowed, provider, tasks[]}`.
- `POST /api/v1/assistant/chat/` com `{task, messages: [{role, content}]}` →
  `{reply, redactions, task}`. Erros: 400 (entrada), 403 `ASSISTANT_PLAN_REQUIRED`,
  429 (limite), 502 (provedor), 503 `ASSISTANT_NOT_CONFIGURED`.

Tarefas: `mensagem`, `organizar`, `documento`, `psicoeducacao`, `livre`.
