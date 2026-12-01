# Permissões por cargo

Pedido: gerenciar o que cada cargo pode fazer, com permissões mais claras, e definir o acesso às configurações por cargo. Situação: aprovado; etapas 1 a 3 feitas.

## Como é hoje

- Seis cargos e 28 permissões fixas em código (`organizations/permissions/capabilities.py`). A clínica não muda nada.
- Configurações usa uma permissão só (`organization.manage_settings`) para quase tudo: feriado, banco, nota fiscal e WhatsApp têm o mesmo peso.
- Cerca de 80 arquivos do backend consultam o cargo direto, ao lado da matriz. Se a matriz mudar, eles não acompanham.
- O frontend repete a matriz à mão, com 10 das 28 permissões, e várias telas usam o papel antigo do usuário (`user.role`) em vez do cargo na clínica.

### Falhas encontradas (sondagem com os seis cargos)

| Onde | O que acontece | Esperado |
|---|---|---|
| Exportar pacientes em planilha | Financeiro, Recepção e Somente leitura baixam a base | Permissão própria |
| Resumo do paciente | Recepção, Financeiro e Somente leitura recebem trecho da última evolução e nomes de documentos clínicos: a rota usava o papel da conta | Cargo na clínica |
| Preferências de mensagem | Terapeuta da equipe vê e altera as de pacientes de colegas | Só os próprios |
| Cadastro completo (`form`) | Cargos administrativos recebem todos os dados do paciente | Cadastro mínimo |
| Total recebido do paciente | Sai para quem não vê o financeiro | Omitir |
| Comunicações | Somente leitura tem a permissão na matriz, mas é barrado | Retirar da matriz: o servidor já negava |
| Lia | O servidor aceita qualquer cargo; só o botão é escondido | Permissão própria, no servidor |
| Respostas de formulários e documentos emitidos | Somente leitura recebia os de todos os pacientes; a prévia de modelo mostrava CPF | Só Proprietário, Administrador e Terapeuta |
| Prontuário | Recepção, Financeiro e Somente leitura são barrados | Correto, manter |

Dois itens da sondagem inicial não eram falhas: o resumo da Visão geral (`reports/overview`) filtra cada bloco por permissão, e os pagamentos do plano são sempre da própria pessoa.

A varredura que achou o resto virou teste permanente: `apps/core/tests/test_role_leaks.py` percorre as rotas de leitura com cada cargo procurando marcas de conteúdo sigiloso, e `test_role_matrix.py` fixa quem passa em cada rota.

## Desenho

### Níveis

Cada cargo tem, por área, um nível simples em vez de dezenas de caixas:

- **Áreas:** pacientes, agenda, prontuário, financeiro, repasses e notas, documentos, formulários, comunicações, relatórios, Lia.
- **Níveis:** sem acesso, ver, ver e alterar.
- **Alcance**, onde faz sentido: só os próprios ou toda a clínica.
- **Ações à parte:** excluir ou arquivar, exportar dados, ver dados bancários, ver valores.

### Configurações

Uma permissão por seção (ver ou alterar): clínica, dados bancários, agenda, feriados, salas, tipos, convênios, atendimento e cobrança, documentos, categorias, fornecedores, repasse, nota fiscal, recebimento online, WhatsApp, agendamento online, equipe. Perfil, segurança, privacidade, aparência e Receita Saúde são pessoais e ficam sempre com a própria pessoa.

### Limites que ninguém muda

1. Proprietário tem tudo e não é editável: a clínica não pode se trancar para fora.
2. Encerrar conta, assinatura, transferir propriedade e editar permissões são só do proprietário.
3. Prontuário só para Proprietário, Administrador e Terapeuta, por sigilo profissional. Recepção, Financeiro e Somente leitura nunca recebem, nem por engano.
4. Evolução confidencial continua só com quem a escreveu (ou permissão explícita no Django). Hoje `records.view_confidential` da matriz não é usada nessa regra.
5. Somente leitura nunca altera.
6. A Lia nunca lê prontuário e nunca dá mais do que a pessoa já tem.

### Tela

Configurações, Equipe, Permissões: um cargo por vez, com resumo em frases ("Vê e altera a agenda de toda a clínica"), botões de nível por área, comparação com o padrão, "Restaurar padrão" e "Ver como este cargo" (prévia do menu). Item travado mostra o motivo. Salvar lista o que muda e quantas pessoas são afetadas.

### Servidor

- `RolePermissions` por organização e cargo, guardando só as diferenças em relação ao padrão. Sem registro, vale o padrão: nada muda para quem não mexer.
- `has_capability` passa a ler o resultado final (padrão + diferenças − limites fixos). Consultas diretas ao cargo migram para ela ou para `scope_for(membership, área)`.
- A API do contexto entrega as permissões efetivas e o frontend deixa de ter matriz própria.
- Cada mudança vai para a auditoria com antes e depois. Vale no pedido seguinte, sem novo login.

## Etapas

1. **Fechar as falhas** da tabela, com teste dos seis cargos por rota. Sem tela nova.
2. **Permissão única:** migrar as consultas diretas ao cargo, sem mudar comportamento. O papel antigo da conta (`user.role`) ficou de fora: trocá-lo muda acesso e precisa de decisão própria. A lista está em `test_role_single_source.py`.
3. **Configurações por seção**, ainda com padrão fixo.
4. **Edição pelo proprietário:** modelo, API, tela e auditoria.
5. **Lia:** permissão própria e escolha, por cargo, das fontes que ela consulta.

A matriz de testes da etapa 1 acompanha todas: 6 cargos, cada rota, com a clínica ao lado para garantir o isolamento.

## Fora do escopo

Cargos personalizados e permissão por pessoa. O modelo não impede acrescentar depois.
