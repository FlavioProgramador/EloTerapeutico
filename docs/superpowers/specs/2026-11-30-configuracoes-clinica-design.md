# Configurações da clínica, repasses, NFS-e e suporte

**Status: proposta, aguardando aprovação.** Nada deste documento está implementado.

## Intenção

Dar ao Elo as funções de gestão que clínicas encontram em outros sistemas, com fluxo e visual próprios. O usuário configura aos poucos, sem formulários longos.

**Não fazer:** copiar layout, textos ou marca do sistema de referência; emitir NFS-e ou guardar certificado A1 (decidido: só configuração); prometer emissão direta no Receita Saúde (decidido: tela nova mais arquivo em lote); apagar prontuário ao encerrar a conta.

## Abordagens

1. **Cadastros por organização, por etapas (proposta).** Dados da clínica passam a pertencer a `Organization`; `PracticeSettings` (por usuário) vira origem da migração e segue legível. Funciona com equipe. Exige migrations aditivas com cópia de dados.
2. Ampliar `PracticeSettings`. Menos código, mas cada usuário teria uma clínica diferente.
3. Guardar tudo em um JSON de configurações. Rápido, mas sem integridade para regras de repasse, fornecedores e convênios.

## O que já existe

| Pedido | Hoje | Falta |
| --- | --- | --- |
| Configure sua clínica | Primeiros passos (4 itens) | progresso, 6 passos calculados no backend, dispensar, "Não emito nota" |
| Menu do paciente | 7 das 9 ações | enviar formulário; exportar dados de um paciente |
| Repasses | nada | regras, fechamentos e despesa |
| NFS-e | nada | checklist, dados fiscais, controle das notas emitidas fora |
| Suporte | textos de ajuda da Lia | artigos, novidades, ideias e votos |
| Clínica | por usuário, com banco e logo | por organização, fiscal, horários |
| Agenda | preferências por usuário | grade da clínica e verificação de conflitos |
| Feriados | `consider_holidays`, sem uso na agenda | cadastro, nacionais e alerta |
| Documentos | cabeçalho e rodapé em texto | identidade visual e prévia |
| Convênios | texto livre no paciente | cadastro e valores |
| Salas | nome, local, capacidade | cor e sala virtual |
| Tipos de atendimento | 6 fixos no código | cadastro com duração e valor |
| Categorias de despesa | 11 fixas no código | cadastro com cor |
| Fornecedores | texto livre (beneficiário) | cadastro com dados bancários |
| WhatsApp | canal, modelos e automações em Comunicações | tela única por interruptores, 2 h antes, aniversário, cancelamento |
| Receita Saúde | arquivo em lote | aba com emissor e pacientes sem CPF |
| Assinatura | página própria | dentro das Configurações |
| Agendamento online | por profissional | página da clínica, endereço, marca, CPF, código de verificação, política |
| Encerrar conta | pedido de exclusão do usuário | encerramento da clínica |

## Etapas (um PR cada)

1. **Base e clínica.** Novo menu em grupos, com busca; Clínica em cinco blocos (dados, fiscais, horários, bancários, profissional); Agenda; Feriados. Fuso preenchido a partir da UF.
2. **Cadastros.** Salas, tipos de atendimento, convênios com valores, categorias, fornecedores.
3. **Paciente e primeiros passos.** Formulário e exportação no menu; "Configure sua clínica".
4. **Repasses.** Regras, fechamentos e geração automática de rascunhos.
5. **Documentos.** Identidade visual com prévia.
6. **Comunicação e agenda online.** WhatsApp e página pública da clínica.
7. **Fiscal e conta.** NFS-e (configuração), Receita Saúde, assinatura e encerramento.
8. **Suporte.** Ajuda, novidades e ideias.

## Regras por função

### Agenda e feriados

- Intervalo da grade, início, fim e fuso são da clínica; visão e filtros continuam por usuário.
- "Alertar conflitos" cobre profissional, sala e paciente. O alerta mostra o conflito e pede confirmação. Desligado, não avisa; a regra `allow_overbooking` continua valendo no backend.
- Feriado tem nome, data, repetição anual e "Alertar ao agendar neste dia". O texto da agenda foi repetido no pedido de feriados; entende-se o alerta como sendo sobre o feriado.
- A agenda online nunca oferece feriado marcado como fechado.

### Cadastros

- Registro em uso é desativado, não apagado. Histórico e relatórios não mudam.
- Tipos, categorias e convênios atuais são migrados para os novos cadastros sem perder o valor antigo.
- Convênios vêm com uma lista inicial removível, com um valor por tipo de atendimento. Nenhum valor vem preenchido.
- Ao agendar, duração e valor são sugeridos nesta ordem: convênio e tipo, valor do paciente, tipo, padrão da clínica. O usuário pode alterar.
- Dados bancários de fornecedor ficam criptografados e mascarados na leitura.

### Menu do paciente

- "Exportar dados" exige gestão do paciente; o prontuário só entra com `records.view`. O download é auditado e não fica salvo no servidor.

### Repasses

- Regra em percentual ou valor fixo. Vale a mais específica: paciente, convênio, tipo, profissional, padrão da clínica.
- Entra sessão realizada no mês e ainda fora de um fechamento. Base: valor da sessão. Recebimento não é exigido.
- Cada sessão entra em no máximo um fechamento (constraint no banco). Valor e regra são congelados no item.
- Rascunho pode ser refeito ou descartado. Confirmar cria uma despesa em Contas a pagar, na mesma transação e uma única vez.
- A geração automática cria só rascunhos. Nada é pago pelo Elo.
- Quem tem `finances.view` vê; quem tem gestão financeira confirma; o terapeuta vê só o próprio.

### NFS-e

- Checklist e dados da empresa e do serviço, sem certificado nem senha.
- Receita paga pode ser marcada como "nota emitida", com número, data e link ou PDF. A emissão ocorre no portal oficial.
- Uma cobrança tem nota ou recibo Receita Saúde, nunca os dois.
- A interface diz que o Elo organiza e não emite.

### WhatsApp e agenda online

- A tela liga e desliga as automações existentes; não cria um segundo motor de envio. Nada é ligado sem ação do usuário.
- Cobrança lembra o responsável financeiro, se houver.
- Código de verificação por WhatsApp só fica disponível com canal conectado; expira e tem limite de tentativas.
- Links atuais da agenda online continuam funcionando.

### Encerrar conta

- Só o proprietário, com senha e confirmação do nome. Oferece exportação antes.
- Cria um pedido com 30 dias para desistir e cancela a renovação da assinatura. Não apaga nada: a guarda dos prontuários é legal e a conclusão é manual.

### Suporte

- Artigos e novidades ficam no código, e a Lia usa a mesma fonte.
- Ideias são moderadas no admin antes de aparecer, sem autor nem clínica. Um voto por usuário. O formulário avisa para não incluir dados de pacientes.

## Interface

- Um assunto por tela, com resumo do que está preenchido; edição em painel lateral.
- Listas têm estado vazio com próximo passo. Interruptores salvam na hora; textos têm botão de salvar.
- Identidade visual do Elo, temas claro e escuro, teclado e celular.

## Segurança e testes

- Todo cadastro é filtrado pela organização no backend, com testes de outra organização e de papel sem acesso.
- Migrations só aditivas; a cópia de dados não apaga a origem.
- Cada etapa passa por pytest, mypy (`mypy .`), ruff, testes do frontend, contrato da API, docs e conferência na tela com organização fictícia própria.

## A cargo de quem implementa

Nomes de modelos, divisão em componentes, textos dos artigos, cores iniciais e lista inicial de convênios.
