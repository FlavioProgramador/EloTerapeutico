# Módulo de relatórios

**Status: implementado; cobertura e operação parcialmente documentadas.**

## Finalidade

Gerar visões agregadas para consultas, pacientes, financeiro e agendamento online, além de exportar resultados.

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/v1/reports/appointments/` | Relatório de consultas |
| GET | `/api/v1/reports/patients/` | Relatório de pacientes |
| GET | `/api/v1/reports/financial/` | Relatório financeiro |
| GET | `/api/v1/reports/online-scheduling/` | Agendamento online |
| GET/POST | `/api/v1/reports/export/` | Exportação conforme view |
| GET | `/api/v1/reports/overview/?days=30` | Visão geral do painel inicial |

Os parâmetros e formato exatos devem ser consultados no OpenAPI gerado pelo commit em execução.

### Visão geral do painel (`overview/`)

Uma única consulta agregada alimenta a tela inicial (`features/dashboard`). `days` aceita `7`, `30`, `90` ou `365`; outro valor vira `30`.

- `period`: datas do período atual e do anterior, de mesmo tamanho.
- `agenda`: um item por dia (anterior + atual) com sessões realizadas, faltas/cancelamentos e marcadas; progresso do mês; total de hoje; sessões de amanhã ainda sem confirmação.
- `finances`: um item por dia com o recebido e o saldo em aberto; formas de pagamento do mês; cobranças vencidas. Valores chegam como string decimal.
- `activity`: até 8 eventos dos últimos 7 dias (pagamentos, sessões encerradas, formulários respondidos). Nenhum conteúdo de prontuário entra aqui.
- `plan`: pacientes cadastrados e limite do plano, só para proprietário e terapeuta com assinatura ativa.

Qualquer membro ativo pode chamar a rota, mas cada seção só aparece para quem tem a capacidade correspondente (`scheduling.view`, `finances.view`, `forms.view`); as demais vêm como `null`. O terapeuta enxerga apenas os próprios atendimentos e cobranças. Testes em `apps/reports/tests/test_overview.py`.

## Frontend

`features/reports/reports-dashboard.tsx` apresenta filtros e resultados no dashboard.

## Regras e segurança

- consultas devem usar apenas dados acessíveis ao usuário;
- agregação não pode contornar confidencialidade;
- filtros de data precisam ter timezone coerente;
- exportações devem registrar auditoria quando contêm dados pessoais;
- CSV deve prevenir formula injection quando valores livres forem exportados;
- relatórios não são documentos contábeis ou clínicos oficiais sem validação.

## Limitações

Os relatórios por domínio dependem das regras e testes dos domínios fonte. A visão geral tem testes próprios de isolamento por terapeuta, recorte por papel e cálculo do saldo em aberto.

[Voltar aos módulos](../README.md)
