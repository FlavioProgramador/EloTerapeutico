# Endpoints — Financeiro

Base canônica: `/api/v1/finances/`.

## Operações

- CRUD de transações;
- `/{id}/pay/`;
- `/{id}/cancel/`;
- `/{id}/refund/`;
- `/pending/`;
- `/summary/`;
- `/export/`;
- `/subscriptions/`;
- `/subscriptions/{id}/status/`;
- `/unbilled-appointments/`;
- `/generate-monthly-charges/`.

O nome visual continua “Financeiro”, mas consumidores HTTP devem usar `finances`.

## Cadastros

- `expense-categories/` e `suppliers/`: CRUD.
- `suppliers/{id}/bank/`: GET/PATCH dos dados bancários, só para quem gere o financeiro.

## Repasses

| Método | Rota | Função |
| --- | --- | --- |
| GET | `/finances/payouts/?month=AAAA-MM` | a fechar, avisos e fechamentos do mês |
| POST | `/finances/payouts/generate/` | gera ou refaz rascunhos (`month`, `therapist` opcional) |
| GET/DELETE | `/finances/payouts/{id}/` | detalhe; descarta só rascunho |
| POST | `/finances/payouts/{id}/confirm/` | confirma e cria a despesa (`due_date`) |
| POST | `/finances/payouts/{id}/reopen/` | volta a rascunho e cancela a despesa não paga |
| GET/POST | `/finances/payout-rules/` | regras, profissionais e configuração |
| PATCH/DELETE | `/finances/payout-rules/{id}/` | altera ou remove uma regra |
| PATCH | `/finances/payout-rules/settings/` | fechamento automático (`auto_draft`, `draft_day`) |
| GET | `/finances/invoices/?month=AAAA-MM` | recebidos do mês e o documento fiscal de cada cobrança |
| GET/PATCH | `/finances/invoices/settings/` | dados do serviço, ativação e checklist |
| GET | `/finances/invoices/export/?month=AAAA-MM` | planilha da contabilidade (com CPF) |
| PUT/DELETE | `/finances/invoices/{id da cobrança}/` | registra ou desfaz a nota (ou desfaz o recibo) |
| GET/POST | `/finances/invoices/{id da cobrança}/file/` | PDF da nota |

Escrita exige gestão financeira e nunca é permitida ao terapeuta da equipe.
