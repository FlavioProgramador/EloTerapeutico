# Módulo de relatórios

**Status: implementado; cobertura e operação parcialmente documentadas.**

## Finalidade

Gerar visões agregadas para consultas, pacientes, financeiro e agendamento online, um painel de indicadores mensais e exportar resultados.

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/v1/reports/appointments/` | Relatório de consultas |
| GET | `/api/v1/reports/patients/` | Relatório de pacientes |
| GET | `/api/v1/reports/financial/` | Relatório financeiro |
| GET | `/api/v1/reports/online-scheduling/` | Agendamento online |
| GET | `/api/v1/reports/indicators/?month=AAAA-MM` | Painel de indicadores do mês (sem `month`, o mês atual) |
| GET | `/api/v1/reports/export/?type=<aba>&format=csv\|pdf` | Exportação em CSV ou PDF (mesmas linhas nos dois). A view ignora `format` na negociação do DRF, que antes respondia 404. |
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

### Painel de indicadores (`indicators/`)

Calculado em `apps/reports/services/indicators.py`. Compara o mês escolhido com o anterior e devolve `kpis`, `previous` e `deltas` (atual − anterior, em pontos percentuais para as taxas):

- `sessions_done`; `miss_rate` = faltas / (realizadas + faltas); `cancellation_rate` = canceladas / (realizadas + faltas + canceladas);
- `occupancy_rate` = minutos das sessões marcadas, realizadas e faltas sobre os minutos de expediente (`WorkingHours` ativos) nos dias do mês; `null` quando não há expediente cadastrado (`has_working_hours` diz qual é o caso);
- `patients_seen`, `new_patients` (primeira sessão realizada na organização caiu no mês) e `retention_rate` (atendidos no mês anterior que voltaram);
- com `finances.view`: `revenue` (pago no mês, por `paid_at`), `average_ticket` e `overdue_amount` (vencido até ontem e ainda em aberto). Sem a capacidade, esses campos vêm `null` e `can_finance` é `false`.

Também devolve `therapists` (uma linha por profissional com sessões no mês) e `trend` (6 meses terminando no escolhido). `is_partial` marca o mês em andamento. A rota exige `reports.view`; terapeuta vê só os próprios números (`scope: "own"`), dono, admin e financeiro veem a organização. Mês inválido responde 400. Testes em `apps/reports/tests/test_indicators.py`.

## Frontend

`features/reports/reports-dashboard.tsx` cuida do período, da exportação CSV e PDF, das abas e dos estados de carregamento e erro. Cada aba tem a própria tela em `features/reports/components/`:

| Aba | Arquivo | Gráficos |
| --- | --- | --- |
| Atendimentos | `appointments-report.tsx` | anéis de comparecimento, cancelamento e falta; colunas empilhadas por mês; barra de situações; horários com pico destacado; ranking por sala ou convênio |
| Pacientes | `patients-report.tsx` | área de novos por mês (coluna quando o período tem um mês só); medidor de ativos; faixa etária; ranking por profissional; lista de risco com dias sem sessão |
| Financeiro | `financial-report.tsx` | cascata da receita bruta ao resultado; projeção de 3 meses (mensalidades + saldo de pacotes dividido por três, como no backend); rosca por convênio; inadimplência por paciente |
| Indicadores | `indicators-report.tsx` | cartões com variação sobre o mês anterior, tabela por profissional e barras dos últimos 6 meses; tem o próprio seletor de mês e não usa o período nem a exportação |
| Agendamento online | `online-scheduling-report.tsx` | funil do acesso à sessão aprovada e medidor de respostas; enquanto `enabled` for `false`, mostra só o que será acompanhado, sem números |

Os gráficos ficam em `components/report-charts.tsx` e as peças comuns (indicador, cartão, anel, linha de tendência, formatação) em `components/report-kit.tsx`. Todos usam só campos que a API devolve; a comparação com o período anterior existe só na aba Indicadores, calculada no backend. As cores das situações são as da agenda. As animações (barras crescendo, linhas sendo desenhadas, números contando) respeitam a preferência de reduzir movimento.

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
