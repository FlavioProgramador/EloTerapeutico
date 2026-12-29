# Pagamento online (Mercado Pago · Checkout Pro)

O paciente paga uma cobrança por Pix ou cartão num link enviado pela clínica. O dinheiro cai direto na conta Mercado Pago da organização: o Elo não intermedia o valor nem cobra comissão.

## Como funciona

1. **Conectar a conta.** Em Financeiro → A receber, a dona ou admin da organização cola o Access Token da própria aplicação Mercado Pago (`APP_USR-…`). O backend valida o token em `GET /users/me` antes de salvar. O token fica criptografado (`EncryptedTextField`) e nunca volta pela API.
2. **Gerar o link.** No menu de uma receita pendente com paciente, use "Link de pagamento". O sistema cria um link público (`PublicCommunicationActionToken`, propósito `payment`, válido por 30 dias). A tela oferece WhatsApp, cópia do link e **Pagar**, que abre o checkout do Mercado Pago em outra aba (útil quando o paciente está presente), e envia por e-mail quando o canal de e-mail está configurado.
3. **Pagar.** A página `/comunicacoes/acao/<token>` mostra o valor em aberto. "Pagar com Mercado Pago" cria uma preferência com o valor calculado no servidor e redireciona para o `init_point`. O endereço de volta é `/comunicacoes/pagamento`, sem o token do paciente: a página guarda o token só naquela aba (`sessionStorage`) e, na volta, reabre a cobrança. Se a volta cair em outra aba ou navegador, aparece uma orientação para abrir de novo o link recebido; a baixa não depende disso.
4. **Dar baixa.** A cobrança só é baixada depois de o pagamento aprovado ser lido na API do Mercado Pago, por um destes três caminhos:
   - **Webhook:** `POST /api/v1/public/payments/mercadopago/<webhook_key>/`. Quando a organização cadastra a assinatura secreta, o `x-signature` é validado. Com `BACKEND_PUBLIC_URL` em HTTPS, cada preferência também leva essa URL em `notification_url` (com `source_news=webhooks`), então o aviso chega mesmo sem cadastro no painel.
   - **Volta do paciente:** a página chama `payment-status`, que busca o pagamento por `external_reference`.
   - **"Conferir pagamento":** botão no modal do link, que usa `POST /api/v1/finances/<id>/payment-sync/`.
   - **Conferência periódica:** a cada 60 s, o Celery beat (`apps.finances.tasks.reconcile_online_payments`, intervalo em `ONLINE_PAYMENTS_RECONCILE_INTERVAL_SECONDS`) confere as tentativas com checkout aberto nas últimas 48 h. Em desenvolvimento, quem faz isso é o `process_communications --automations-every`. Serve de rede de segurança quando o webhook não chega.

### Atualização automática das telas

- **Financeiro → A receber:** com receita em aberto na tela, a lista recarrega a cada 15 s. Quando uma cobrança aparece paga, a tela mostra o aviso "Pagamento recebido" e atualiza os totais.
- **Modal do link:** enquanto está aberto, confere a cada 6 s, por até 15 min, e mostra "Pagamento recebido" assim que o pagamento é aprovado.
- **Página do paciente:** depois de voltar do checkout, ou enquanto o pagamento está em processamento, confere a cada 8 s, por até 10 min. O `payment-status` tem uma cota própria de 100 consultas a cada 10 min por link, separada da cota das outras ações (8 a cada 5 min).

A baixa usa `register_payment`. É idempotente (`OnlinePayment.applied_at`) e só aceita pagamentos em BRL do mesmo vendedor (`collector_id`). Ela nunca registra mais que o valor em aberto.

## Modelos

- `PaymentGatewayAccount`: uma por organização. Guarda o token e a assinatura do webhook (criptografados), além de `webhook_key`, `account_id` e `account_label`.
- `OnlinePayment`: uma tentativa de pagamento. Guarda `external_reference` (UUID), preferência, id do pagamento, status e `applied_at`.

## API

| Método | Rota | Permissão |
|---|---|---|
| GET | `/api/v1/finances/payment-gateway/` | `finances.view` |
| PUT, DELETE | `/api/v1/finances/payment-gateway/` | `organization.manage_settings` (dona/admin) |
| POST | `/api/v1/finances/<id>/payment-link/` | `finances.manage` |
| POST | `/api/v1/finances/<id>/payment-sync/` | `finances.manage` |
| POST | `/api/v1/public/communications/actions/<token>/pay/` | link público |
| POST | `/api/v1/public/communications/actions/<token>/payment-status/` | link público |
| POST | `/api/v1/public/payments/mercadopago/<webhook_key>/` | Mercado Pago |

## Configuração

- `BACKEND_PUBLIC_URL`: endereço público HTTPS do backend, usado para montar a URL do webhook mostrada na tela. Sem ele, a baixa acontece pela volta do paciente ou por "Conferir pagamento".
- O webhook é chamado direto no backend, não pelo BFF: o BFF recusa chamadas públicas sem origem confiável.
- O `auto_return` só é enviado quando o `FRONTEND_URL` é HTTPS público, porque o Mercado Pago recusa retorno para localhost.

## Testar antes de produção

1. Crie uma aplicação (Checkout Pro) no [painel do Mercado Pago](https://www.mercadopago.com.br/developers/panel/app) e copie as credenciais de teste.
2. Crie um usuário comprador de teste e use os cartões de teste do Brasil.
3. Rode `/mp-review` antes de trocar para as credenciais de produção.

## Estornos e contestações

Depois da baixa, o mesmo caminho (webhook, conferências) acompanha o pagamento no Mercado Pago:

| No Mercado Pago | Tentativa | Cobrança | Aviso no sino |
|---|---|---|---|
| `refunded` (estorno total) | Estornado | Vai para **Estornado**, se este pagamento quitou a cobrança sozinho | "Pagamento estornado" |
| `charged_back` (contestação perdida) | Contestação perdida | Igual ao estorno total | "Contestação perdida" |
| `approved` com `transaction_amount_refunded` (estorno parcial) | Aprovado, com `refunded_amount` | Continua paga | "Estorno parcial", para revisar |
| `in_mediation` (contestação aberta) | Em contestação | Continua paga | "Pagamento em contestação" |

- Quando a cobrança teve outros pagamentos além deste, nada muda sozinho: o aviso pede para conferir no Financeiro.
- O aviso vai para o terapeuta da cobrança e para dona, administradores e financeiro da organização, sem nome do paciente, uma vez por evento.
- Sem webhook, `apps.finances.tasks.reconcile_online_payment_reversals` relê a cada 6 h (`ONLINE_PAYMENTS_REVERSALS_INTERVAL_SECONDS`) os pagamentos baixados nos últimos 90 dias. Em desenvolvimento, o `process_communications --automations-every` faz o mesmo.

## Limites conhecidos

- Um estorno total de cobrança paga em partes (online e manual) não é revertido sozinho: precisa de ajuste manual.
- Uma organização tem uma única conta Mercado Pago. O valor de todos os terapeutas cai nela.
