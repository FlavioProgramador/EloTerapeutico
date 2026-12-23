# Módulo financeiro

**Status: implementado.**

Controla receitas, despesas, mensalidades, pagamento online, recibos, notas fiscais e repasses da clínica. Este domínio é diferente do billing da assinatura do Elo Terapêutico.

## Entidades

- `FinancialTransaction`: receita ou despesa;
- `MonthlySubscription`: mensalidade de paciente, não assinatura SaaS;
- `ExpenseCategory` e `Supplier`: categorias de despesa e fornecedores;
- `PaymentGatewayAccount` e `OnlinePayment`: conta Mercado Pago da clínica e tentativas de pagamento;
- `FiscalSettings`, `ReceitaSaudeSettings` e `FiscalDocument`: nota fiscal e Receita Saúde;
- `PayoutRule`, `PayoutClosing`, `PayoutItem` e `PayoutSettings`: repasses aos profissionais.

## Onde está cada assunto

| Assunto | Documento |
| --- | --- |
| Mensalidades e cobrança automática | [mensalidades-recorrentes.md](mensalidades-recorrentes.md) |
| Pagamento online, estornos e contestações | [pagamento-online.md](pagamento-online.md) |
| Recibo em PDF e Carnê-Leão | [recibos-e-carne-leao.md](recibos-e-carne-leao.md) |
| Repasses | [Configurações › Repasses](../configuracoes.md#repasses) |
| Nota fiscal e Receita Saúde | [Configurações › Nota fiscal](../configuracoes.md#nota-fiscal-e-receita-saúde) |
| Rotas | [Endpoints do financeiro](../../07-api/endpoints/finances.md) |

## Quem vê e quem altera

- dono, administrador e financeiro alcançam a clínica toda;
- o terapeuta da equipe vê e lança só o próprio; não altera categorias, fornecedores nem repasses;
- recepção e somente leitura não acessam;
- o responsável pelo lançamento segue o vínculo na clínica, não o papel da conta ([regras](../../../backend/apps/finances/README.md#regras-essenciais));
- sem o Financeiro no plano, o módulo fica só para leitura e a cobrança automática para.

## API

A API canônica está em `/api/v1/finances/` e preserva CRUD, pagamentos, cancelamentos, estornos, resumos, exportações, mensalidades e geração de cobranças por consulta.

## Backend

O package Python é `apps.finances`, mas o app label histórico permanece `financeiro` para preservar banco, migrations, permissões e URLs administrativas.

## Frontend

A feature e o nome visual continuam `features/financeiro` e “Financeiro”.
