# Escalas padronizadas (PHQ-9 e GAD-7)

A biblioteca de modelos do sistema traz duas escalas de uso livre, com o texto em português e a pontuação automática:

| Escala | Perguntas | Pontos | Faixas de referência |
|---|---|---|---|
| PHQ-9 · Questionário sobre a saúde do paciente | 9 | 0–27 | Mínima 0–4 · Leve 5–9 · Moderada 10–14 · Moderadamente grave 15–19 · Grave 20–27 |
| GAD-7 · Escala de ansiedade generalizada | 7 | 0–21 | Mínima 0–4 · Leve 5–9 · Moderada 10–14 · Grave 15–21 |

**O sistema só soma pontos e mostra a faixa publicada do instrumento.** A interpretação é do terapeuta: nada aqui é diagnóstico.

## Como aplicar

- **No atendimento:** no prontuário, aba Formulários → "Aplicar PHQ-9" ou "Aplicar GAD-7". O terapeuta marca as respostas do paciente.
- **À distância:** crie o formulário a partir do modelo em Formulários e envie pelo link. O paciente responde na página pública ou no portal.

Os dois caminhos gravam a resposta no módulo de formulários (`FormSubmission`) e pontuam do mesmo jeito.

## Pontuação

- As regras ficam em `apps/forms/services/scales.py`. As perguntas são reconhecidas pelo `internal_id` (`phq9_1`…`phq9_9`, `gad7_1`…`gad7_7`) e as respostas pelo texto oficial da opção (0 a 3 pontos).
- Ao enviar, a resposta recebe `score`, `score_band` e `score_flags`.
- Se o formulário foi editado e a conta não fecha (pergunta removida, opção reescrita), a resposta fica **sem pontuação**, em vez de mostrar um número errado.
- A escala de um formulário vem do modelo de origem (`FormTemplate.scale_key`).

## Item que pede atenção

No PHQ-9, a pergunta 9 (pensamentos de morte ou de se ferir) com qualquer pontuação acima de zero:

- marca a resposta (`score_flags`);
- manda ao terapeuta um aviso de prioridade alta no sino. O aviso não traz o nome do paciente e leva ao cadastro dele.

## Evolução no prontuário

A aba Formulários do prontuário mostra um gráfico por escala, com a pontuação ao longo do tempo e as faixas ao fundo. Pontos com item de atenção aparecem em destaque.

## Acesso

| Rota | Quem |
|---|---|
| `GET /api/v1/forms/scales/` | Quem acessa formulários (definições, sem dados de paciente) |
| `GET /api/v1/forms/scales/history/?patient=<id>` | Mesma regra do prontuário (`records.view` + vínculo com o paciente) |
| `POST /api/v1/forms/scales/apply/` | Mesma regra do prontuário (`records.create` + vínculo) |

Recepção, financeiro e somente leitura não veem pontuações. Um terapeuta só vê as dos próprios pacientes (ou dos pacientes ligados a ele).

## Mudança na aba Formulários do prontuário

A aba oferecia "BAI" e "BDI" simulados, com 5 perguntas inventadas cada. Eles foram retirados porque:

- os inventários de Beck são protegidos por direitos autorais;
- uma soma com 5 perguntas não tem validade clínica.

As respostas antigas continuam listadas na aba.
