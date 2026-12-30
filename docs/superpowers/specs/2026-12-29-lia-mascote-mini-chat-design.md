# Lia: visual, mascote, mini chat, sugestões e novas capacidades

Pedido: deixar a Lia mais bonita e acolhedora, com mais capacidade de fazer coisas, um mascote com mini chat ciente do módulo e sugestões para o dia a dia. Situação: aprovado em 29/12/2026, a partir de uma prévia clicável.

## O que não muda

- Nada é feito sem confirmação: a Lia só monta propostas, e a tela executa pela rota de sempre, com as permissões, validações e auditoria dela.
- Nomes de pacientes reconhecidos, CPF, telefone e e-mail não vão para o provedor. Prontuário, evoluções e respostas não entram na conversa.
- Sem diagnóstico, prescrição nem decisão clínica.
- Cada dado segue a clínica ativa, o papel e o alcance da pessoa.

## Partes

1. **Visual e mascote.** Abertura com uma cena de janela e a Lia no parapeito; os elos da marca viram os óculos dela. Os dados que ela consulta ficam em um botão só. O mascote fica no canto das telas, só para quem pode usar a Lia, e pode ser desligado em Configurações → Aparência (vale por navegador).
2. **Mini chat.** O mascote abre uma conversa sobre a tela atual. O servidor recebe só a chave do módulo, de uma lista fixa; nunca o conteúdo da tela, o endereço ou um paciente. A mesma conversa abre inteira na tela da Lia.
3. **Sugestões do dia.** Até três por vez, com motivo, ação e "Hoje não". Calculadas no banco, sem IA, com as permissões de cada tela.
4. **Agenda.** Registrar desfecho de sessões passadas, horários livres com a lista de espera, bloqueio de agenda.
5. **Financeiro.** Sessões sem cobrança, gerar cobranças, registrar pagamento.

## Caminhos considerados

| Caminho | Troca | Decisão |
| --- | --- | --- |
| Mini chat com estado próprio | Duas implementações do envio, das propostas e dos erros | Recusado |
| **Mini chat sobre o mesmo controlador da tela da Lia** | O controlador ganha opções, mas as garantias são as mesmas nos dois lugares | Escolhido |
| Enviar o conteúdo da tela como contexto | Respostas mais ricas, mas dados de paciente e de prontuário sairiam | Recusado |
| A Lia executar no servidor depois do "sim" na conversa | Menos cliques, mas perde a confirmação explícita e a auditoria da rota | Recusado |
