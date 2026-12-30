# Módulo de assinaturas, pagamentos e integrações

**Status:** refatorado para mensal recorrente, anual à vista e anual parcelado. Requer Asaas e webhook configurados.

## Finalidade

Controlar a contratação do Elo Terapêutico, o direito de acesso do terapeuta, cobranças, parcelas, faturas, inadimplência e integração com o gateway. Este domínio é separado do financeiro clínico de pacientes.

## Arquitetura de domínio

### `Plan`

Define o produto, limites e recursos habilitados. Os campos legados de preço e ciclo permanecem temporariamente para migração.

`GET /api/v1/billing/plans/` (público) devolve, por plano, `features` (inclui
`telemedicine`), `max_patients`, `max_storage_mb` e `communications`:
`{enabled, emails_per_month, custom_templates, automations, whatsapp}`, vindo de
`CommunicationPlanEntitlement`. Nos limites, `null` é sem limite e `0` é não incluso.
Plano sem linha de limites mostra os padrões do model, que Comunicações cria no
primeiro uso; a listagem não grava nada.

### `PlanPrice`

Define uma opção comercial do plano:

- `RECURRING`: cobrança recorrente mensal ou anual;
- `ONE_TIME`: pagamento anual à vista;
- `INSTALLMENT`: contratação anual parcelada;
- valor, moeda, desconto, vigência e limite de parcelas.

O backend sempre usa o preço cadastrado. Valores enviados pelo navegador não determinam a cobrança.

### `BillingOrder`

Representa a contratação. Armazena snapshot comercial, valor total, modalidade, quantidade de parcelas, referência externa, IDs do gateway e chave de idempotência.

Status principais: `DRAFT`, `PENDING`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, `CANCELED`, `REFUNDED`, `CHARGEBACK`, `FAILED` e `EXPIRED`.

### `Subscription`

Representa somente o direito de acesso ao SaaS. Mantém período, carência, cancelamento agendado, suspensão e vínculo com a contratação vigente.

Status: `TRIALING`, `PENDING`, `ACTIVE`, `PAST_DUE`, `SUSPENDED`, `CANCELED` e `EXPIRED`.

### `Payment`

Cada registro representa uma cobrança ou parcela individual. Inclui:

- `installment_number` e `installment_count`;
- valor bruto e líquido;
- vencimento original e atual;
- status financeiro;
- forma de pagamento;
- links de fatura, boleto e comprovante;
- IDs de assinatura e parcelamento do Asaas;
- payload sanitizado.

### `WebhookEvent`

Fila persistida de eventos do gateway. Registra estado, tentativas, próxima tentativa, erro controlado e payload sanitizado.

## Fluxos comerciais

### Mensal recorrente

1. Cria contratação local com idempotência.
2. Cria assinatura mensal no Asaas.
3. Mantém acesso pendente.
4. Webhook confirmado ativa um mês de calendário.
5. No atraso, o acesso continua durante a carência; depois dela, é bloqueado.

### Anual à vista

1. Cria cobrança única.
2. Persiste a fatura local.
3. Confirmação concede doze meses de calendário.
4. A renovação é uma nova contratação.

### Anual parcelado

1. O usuário escolhe entre o mínimo e o máximo configurados.
2. O backend envia `installmentCount` e `totalValue` ao Asaas.
3. Salva o ID do parcelamento.
4. Sincroniza todas as cobranças do parcelamento.
5. Cada parcela aparece como “Parcela X de Y”.
6. A confirmação válida concede o período anual conforme a política de acesso.

## Recursos e limites por plano

Vale o plano da **dona da clínica ativa** para toda a equipe, mesmo que a pessoa tenha assinatura própria. A regra fica em um lugar só, `apps/billing/api/access/plan_gate.py`, e roda na autenticação. Rotas públicas de pacientes não autenticam e continuam funcionando em qualquer plano.

| Módulo | Recurso do plano | Fora do plano |
| --- | --- | --- |
| Financeiro, Formulários, Documentos, Agenda, Prontuário | `financial`, `forms`, `documents`, `agenda`, `clinical_records` | lê e baixa; não cria, edita nem exclui |
| Relatórios | `reports` | bloqueados, porque só têm leitura; o resumo da página inicial continua |
| Pacientes | todos os planos | vale o limite `max_patients`; com a assinatura da dona vencida, só leitura e exportação dos dados do paciente |
| Lia, telemedicina e comunicações | regra própria de cada módulo | inalterado |

As recusas são sempre `403`, com `error.code` estável e `error.details` com `feature`, `plan`, `used` e `limit` quando fizerem sentido:

- `PLAN_FEATURE_REQUIRED`: o plano não inclui o recurso;
- `PLAN_PATIENT_LIMIT_REACHED`: limite de pacientes ativos;
- `PLAN_STORAGE_LIMIT_REACHED`: limite de armazenamento;
- `CLINIC_SUBSCRIPTION_INACTIVE`: a assinatura da dona não está em vigor.

Limites:

- **pacientes:** conta os ativos de toda a clínica (e das outras clínicas da mesma dona). Vale no cadastro, na restauração, na importação CSV (tudo ou nada) e no agendamento online;
- **agendamento online:** pedido de paciente novo acima do limite fica pendente, sem ficha nem confirmação automática, e a equipe é avisada. Paciente já cadastrado continua sendo confirmado. Sem Agenda no plano, todo pedido fica pendente;
- **armazenamento:** soma documentos clínicos e anexos de evolução. Fotos, logos, notas fiscais e PDFs gerados não entram na conta.

Sem o Financeiro no plano, a cobrança recorrente dos pacientes e os rascunhos automáticos de repasse param. O vencimento das mensalidades avança sem gerar cobrança, para a volta ao plano não cobrar atrasados. Nenhum dado é apagado.

Na tela, `GET /api/v1/billing/entitlement/` informa `features` e `can_change_plan`; o módulo mostra o aviso de leitura e toda recusa leva a `/billing/upgrade`.

## Idempotência

`checkout/create/` exige uma chave de idempotência para o contrato novo. Repetições com a mesma chave retornam a mesma contratação e não geram outra cobrança.

O endpoint legado que envia apenas `plan_id` ou `plan_slug` permanece temporariamente compatível e gera uma chave interna, mas novos clientes devem sempre enviar `Idempotency-Key`.

## Troca de plano

A contratação nova é criada sem substituir a assinatura vigente. Somente após pagamento confirmado o serviço de acesso:

- troca plano e preço vigentes;
- inicia o novo período;
- atualiza os IDs do gateway;
- marca a assinatura recorrente anterior para cancelamento na reconciliação.

Mudar a modalidade no mesmo plano, como de mensal para anual, segue o mesmo fluxo.

Assim, uma falha no novo checkout não interrompe o plano atual.

A marca para cancelamento (`previous_subscription_cancel_pending` e `previous_gateway_subscription_id`, no `metadata` da contratação nova) é gravada sempre que o pagamento de outra contratação substitui uma recorrência existente e diferente. Vale para o anual recorrente, à vista ou parcelado, e não depende do `is_plan_change` gravado na criação da contratação. Renovar a mesma contratação ou converter um teste gratuito não marca nada.

Quem encerra a recorrência no Asaas é a reconciliação. Com `BILLING_AUTO_CANCEL_ENABLED=False` (padrão), ela só conta a pendência, e as duas recorrências continuam cobrando até alguém rodar `python manage.py reconcile_billing`.

## Cancelamento

- **Ao fim do período:** mantém acesso até `access_ends_at`; a reconciliação cancela a recorrência no gateway e encerra a assinatura local.
- **Imediato:** operação explícita separada; não implica estorno automático.
- **Retomar renovação:** remove o cancelamento agendado antes do fim do período.

## Inadimplência

Fluxo padrão:

```text
Pagamento vencido
→ PAST_DUE (acesso mantido durante a carência: BILLING_GRACE_PERIOD_DAYS, 5 dias)
→ fim da carência (acesso bloqueado)
→ SUSPENDED
→ pagamento confirmado
→ ACTIVE
```

**A carência mantém o acesso** da dona e da equipe, com o código `PAYMENT_GRACE_PERIOD`, e a dona vê um aviso com a data-limite. Depois dela, as rotas dos módulos respondem 402 com `PAYMENT_PAST_DUE`, mesmo que a assinatura ainda não tenha passado a `SUSPENDED`.

- A carência começa no que vier primeiro: o aviso de atraso do Asaas ou o fim do período pago de uma assinatura que renova sozinha. Se o período pago já terminou, conta do fim dele, mesmo que o aviso chegue dias depois.
- Vale uma vez por atraso: aviso repetido ou fatura nova não a renova nem reabre uma assinatura suspensa.
- Não há carência para quem nunca pagou, para plano que não renova sozinho nem depois do período pago de quem agendou o cancelamento.
- O pagamento da renovação reativa a assinatura durante a carência e depois dela.
- Também reativa uma assinatura `EXPIRED`, se a pessoa não tiver outra em uso e o período pago ainda não tiver terminado. `CANCELED` nunca volta.
- A renovação paga não desfaz um cancelamento agendado: a pessoa usa o período que pagou e a assinatura termina no fim dele. Só uma nova contratação desfaz o pedido.
- Aviso sobre uma contratação já substituída não muda a assinatura atual. O pagamento fica registrado, com o alerta `billing_payment_of_replaced_order` no log, para avaliar o estorno. Atraso de uma troca de plano não concluída também não bloqueia o plano atual.

Dados do usuário não são apagados. Faturas e regularização continuam disponíveis.

## Webhooks

Eventos são:

1. autenticados;
2. persistidos com redaction;
3. deduplicados por ID/hash;
4. processados com máquina de estados;
5. mantidos para retry quando a contratação ainda não existe;
6. reprocessáveis por worker.

Eventos desconhecidos são registrados como `IGNORED` e não causam erro 500.

### Worker

```bash
python manage.py run_billing_webhook_worker
python manage.py run_billing_webhook_worker --once
```

O worker usa `select_for_update(skip_locked=True)`, lease temporário e retry com backoff.

## Reconciliação

```bash
python manage.py reconcile_billing
python manage.py reconcile_billing --order <uuid-publico>
python manage.py reconcile_billing --dry-run
```

O Celery Beat roda duas tarefas, a cada 60 minutos por padrão:

| Tarefa | O que faz |
| --- | --- |
| `reconcile_asaas_payments` | atualiza as cobranças em aberto |
| `reconcile_subscription_lifecycle` | suspende assinaturas após a carência, efetiva cancelamentos ao final do período e encerra recorrências anteriores após troca de plano. Os encerramentos no Asaas exigem `BILLING_AUTO_CANCEL_ENABLED=True` |

O comando faz o mesmo que a segunda tarefa, com o mesmo serviço (`services/reconciliation.py`), e também importa parcelas e cobranças ausentes de todas as contratações. Essa importação consulta o Asaas uma vez por contratação e só roda pelo comando. `--order` limita a importação e a troca de plano a uma contratação; suspensões e cancelamentos vencidos são sempre processados.

`--dry-run` lista o que seria encerrado, suspenso ou adiado, sem gravar nem chamar o Asaas. Usa a mesma seleção da execução real e mostra o ID da assinatura, o ID da recorrência, a situação, a data, o plano e o motivo, sem dados da pessoa. Só uma diferença é possível: a execução real consulta o Asaas e adia quem já pagou a renovação.

Regras da reconciliação de assinaturas:

- cada assinatura é travada, reavaliada e gravada sozinha; duas execuções simultâneas não cancelam duas vezes;
- a assinatura local só vira `CANCELED` depois que o Asaas confirma a remoção. Em caso de falha, ela continua pendente e é tentada na próxima execução, sem impedir as outras. Quem falha vai para o fim da fila;
- se o Asaas recusar a remoção, o serviço consulta a assinatura e só conclui se ela já constar como removida (`deleted`);
- se a renovação já foi paga e o webhook ainda não a aplicou, o cancelamento espera e conta como falha; o pagamento renova a assinatura;
- uma assinatura suspensa ou já expirada com cancelamento agendado também é encerrada no Asaas;
- falhas geram o log `billing_lifecycle_failed`, com a operação e o ID interno.

### Ordem de publicação

`BILLING_AUTO_CANCEL_ENABLED` nasce desligada porque remover uma recorrência no Asaas não tem volta e apaga as cobranças pendentes ou vencidas dela. **Enquanto estiver desligada, quem cancelou pode continuar sendo cobrado**; não adie os passos abaixo.

1. Publique com `BILLING_AUTO_CANCEL_ENABLED=False`.
2. Rode `python manage.py reconcile_billing --dry-run`.
3. Confira a lista com o painel do Asaas.
4. Rode `python manage.py reconcile_billing`. O comando encerra mesmo com a configuração desligada, porque é uma ação explícita.
5. Defina `BILLING_AUTO_CANCEL_ENABLED=True` e reinicie os workers.

## Frontend

O frontend oferece:

- seletor mensal/anual;
- anual à vista ou parcelado;
- cálculo estimado das parcelas;
- checkout com revisão;
- resumo da assinatura;
- cancelamento agendado e retomada;
- resumo financeiro das faturas;
- filtros por status;
- “Parcela X de Y”;
- atualização manual de uma fatura;
- links de cobrança, boleto e comprovante.

A página pública `/precos` (landing) compara os planos recurso por recurso com os
mesmos dados de `billing/plans/`: o que cada plano acrescenta ao anterior, a tabela
por grupo (Consultório, Gestão, Comunicação, Lia e espaço) e as respostas sobre
teste, troca e cancelamento. Uma linha só aparece se algum plano a incluir; a chave
Mensal/Anual só aparece quando todos os planos têm os dois preços. Lógica em
`frontend/src/features/landing/pricing/pricing-data.ts`.

## Segurança

- chave do Asaas somente no backend;
- token do webhook comparado de forma segura;
- nenhum dado clínico é enviado ao gateway;
- preço e status nunca são confiados ao frontend;
- payload de auditoria é sanitizado;
- cartão bruto e CVV não são persistidos;
- faturas são filtradas por proprietário;
- transações e locks protegem concorrência;
- respostas públicas não expõem customer ID, token ou payload privado.

## Variáveis

```text
ASAAS_API_KEY
ASAAS_BASE_URL
ASAAS_WEBHOOK_TOKEN
BILLING_TRIAL_DAYS
BILLING_GRACE_PERIOD_DAYS
BILLING_MAX_INSTALLMENTS
BILLING_WEBHOOK_MAX_RETRIES
BILLING_RECONCILIATION_ENABLED
BILLING_RECONCILIATION_INTERVAL_MINUTES
BILLING_AUTO_CANCEL_ENABLED
BILLING_CHECKOUT_EXPIRATION_MINUTES
```

## Limitações e riscos residuais

- cartão de crédito permanece desabilitado no frontend até integração com checkout hospedado ou tokenização oficial do Asaas;
- o ambiente de produção precisa de um Celery Beat ativo e de `BILLING_AUTO_CANCEL_ENABLED=True`; sem os dois, cancelamentos agendados não chegam ao Asaas e o cliente continua sendo cobrado;
- estorno automático não é aplicado sem política comercial explícita;
- pró-rata não é calculado automaticamente;
- mudanças futuras devem remover os campos legados de preço do `Plan` após a migração completa.

[Voltar aos módulos](../README.md)
