# Mensalidades com cobrança recorrente

Uma mensalidade (`MonthlySubscription`) define sessões fixas na semana, o valor mensal e o dia de vencimento. Desde esta versão, **a cobrança de cada mês sai sozinha**.

## Como funciona

Uma rotina idempotente (`apps.finances.services.recurring_billing.bill_due_subscriptions`) roda a cada 6 h pelo Celery beat (`RECURRING_BILLING_INTERVAL_SECONDS`). Em desenvolvimento, roda pelo `process_communications --automations-every`. Para cada mensalidade **ativa**:

1. Quando faltam "Cobrar quantos dias antes" dias para `next_billing_date` (campo `reminder_days_before`; 5 se vazio), cria a cobrança daquele vencimento. É **uma por mensalidade e vencimento**: rodar de novo não duplica, e a primeira cobrança criada junto com a mensalidade não se repete.
2. Avança `next_billing_date` para o mesmo dia do mês seguinte.
3. Com o **Mercado Pago conectado** e e-mail no cadastro do paciente, manda o link de pagamento por e-mail, pelo mesmo caminho do botão "Link de pagamento". A baixa continua automática pelo pagamento online.

Mais regras:

- Mensalidades **pausadas ou canceladas** não são cobradas.
- Se o próximo vencimento passa da **data de término**, a mensalidade é encerrada (`ended`).
- Mensalidade atrasada recupera **até 3 vencimentos por rodada**.
- Uma falha numa mensalidade não interrompe as outras e fica só no log técnico.

## Na tela

- O cartão da mensalidade mostra a próxima cobrança e quando ela sai ("Sai sozinha N dia(s) antes, com link por e-mail").
- No formulário, "Cobrar quantos dias antes" vem com 5. O "Link fixo de pagamento" só serve para quem não usa o pagamento online.

## Limites

- O paciente paga cada mês pelo link, com Pix ou cartão. Não há débito automático no cartão (assinatura do Mercado Pago).
- Sem o canal de e-mail ativo, a cobrança é criada, mas o link precisa ser enviado pela equipe (WhatsApp ou cópia, no menu da cobrança).
