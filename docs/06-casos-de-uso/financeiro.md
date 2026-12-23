# Casos de uso — Financeiro

## Registrar transação

O terapeuta registra no próprio escopo; dono, administrador e financeiro registram em nome de quem atendeu. Paciente e consulta, quando informados, devem ser da mesma clínica e do profissional responsável.

## Registrar pagamento

Pagamentos podem ser parciais ou integrais. O backend bloqueia valor maior que o saldo e transações incompatíveis com pagamento.

## Cancelar ou estornar

Cancelamento é permitido em pendente/parcial; estorno somente em pago. As ações preservam o histórico.

## Mensalidades

A criação da mensalidade e da primeira cobrança ocorre na mesma transação de banco.

## Cobrança por consulta

A geração em lote é idempotente e preserva o contrato `created`, `skipped` e `created_count`.
