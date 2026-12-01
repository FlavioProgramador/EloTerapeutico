# Plano terapêutico

A aba **Plano terapêutico** do prontuário (`?tab=plan`) reúne as metas do paciente (`TreatmentGoal`): objetivo, prioridade, prazo, estratégias, critérios de avaliação e progresso.

## Acompanhamento sessão a sessão

"Registrar acompanhamento" em cada meta grava um `GoalProgressUpdate`:

| Campo | Uso |
|---|---|
| `progress` | 0 a 100% naquele momento |
| `recorded_on` | data do registro (não aceita data futura; aceita registro retroativo) |
| `evolution` | sessão (evolução) em que a meta foi trabalhada, opcional e só do mesmo paciente |
| `note` | o que mudou (criptografado em repouso) |

- O progresso da meta passa a ser o do registro **mais recente por data**. Um registro retroativo entra no histórico sem sobrescrever o atual.
- Vincular uma evolução também a liga à meta (`TreatmentGoal.evolutions`).
- Meta arquivada não recebe acompanhamento.

## Resumo para reavaliação

`/dashboard/records/<id>/plano` monta o resumo do plano, feito para imprimir ou salvar em PDF pelo navegador:

- metas em andamento, concluídas e progresso médio;
- para cada meta: período, prazo (com aviso de prazo vencido), sessões trabalhadas, progresso inicial → atual com um minigráfico, estratégias, critérios e a tabela de acompanhamentos.

Na impressão só o relatório aparece. A tela também usa o fundo claro de papel.

## Acesso

| Rota | Regra |
|---|---|
| `GET/POST /api/v1/records/goals/<id>/progress/` | Prontuário (`ClinicalPatientMixin`). Registrar exige `records.update` |
| `GET /api/v1/records/patients/<id>/plan-summary/` | Prontuário. Fica no log de auditoria como visualização |

Recepção, financeiro e somente leitura não acessam. Um terapeuta só vê os pacientes dele (ou ligados a ele).
