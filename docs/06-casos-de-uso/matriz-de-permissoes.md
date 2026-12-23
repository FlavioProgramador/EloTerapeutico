# Matriz de permissões, dados e riscos

| Ator | Módulo/caso | Permissão principal | Dados acessados | Risco | Status |
| --- | --- | --- | --- | --- | --- |
| Público | Cadastro/login/reset | `AllowAny` + rate limit | identidade e credencial | enumeração/brute force | Implementado |
| Dono, admin e terapeuta | Gerir paciente | `patients.view`, `patients.create` e `patients.update`; terapeuta só os pacientes vinculados | cadastro e responsáveis | acesso cruzado | Implementado |
| Recepcionista | Cadastrar/consultar paciente | `patients.view` e `patients.create`; o cargo também tem `patients.update`, mas a checagem por paciente recusa a alteração | dados administrativos | escalada para clínico | Implementado |
| Dono, admin e terapeuta | Criar evolução | acesso clínico ao paciente (`records.view`) | dado clínico sensível | vazamento/alteração | Implementado |
| Autor/permissão explícita | Ver evolução confidencial | codename records | conteúdo clínico | acesso privilegiado | Implementado |
| Dono, admin e terapeuta | Exportar prontuário | acesso clínico ao paciente (`records.view`) e auditoria; com evolução confidencial de outro autor, exige também `records.export_confidential_evolution` | conjunto clínico | exfiltração | Implementado |
| Worker | Processar exportação | acesso interno ao banco/storage | prontuário autorizado | job indevido | Implementado |
| Dono, admin, recepcionista e terapeuta | Agenda | `scheduling.manage`; terapeuta só a própria | horários e paciente | conflito/vazamento | Implementado |
| Dono, admin, financeiro e terapeuta | Financeiro | `finances.view` e `finances.manage`; terapeuta só o próprio | valores e pagamentos | exposição financeira | Implementado |
| Dono, admin e terapeuta | Gerar documento | `documents.manage` + acesso ao paciente | dados pessoais/clínicos | documento incorreto | Implementado |
| Usuário autenticado | Checkout | própria conta | cobrança/CPF no trânsito | fraude/vazamento | Implementado |
| Asaas | Webhook | token compartilhado | evento de pagamento | falsificação/replay | Implementado |
| Mercado Pago | Webhook | chave por clínica na URL, assinatura opcional e consulta à API | evento de pagamento | falsificação/replay | Implementado; não validado com credenciais reais |
| Paciente | Portal | link de uso único por e-mail e sessão de 12 horas | próprias sessões, cobranças, formulários e documentos enviados | acesso indevido ao e-mail | Implementado; depende do canal de e-mail |
| Público | Agendamento online | `AllowAny` + limite por IP; código por WhatsApp opcional | nome, contato e horário | abuso/pedido em nome de outra pessoa | Implementado; não validado com pacientes reais |
| Dono, admin e terapeuta | Lia | `assistant.use` + permissão de cada consulta | dados do consultório conforme o papel | envio de dados ao provedor de IA | Implementado; desligado até configurar provedor |
| Staff | Admin | Django permissions | múltiplos domínios | excesso de privilégio | Implementado |
| Clínica/tenant | Isolamento institucional | organização ativa + vínculo ativo | todos | mistura entre clínicas | Implementado; rotas públicas, caches e integrações dependem de revisão |

## Observações

- permissões de interface não substituem backend;
- evolução confidencial exige autoria ou permissão explícita; no Django Admin e nos anexos, isso vale também para o superusuário;
- acesso ao paciente não implica acesso irrestrito ao prontuário;
- a organização ativa vem do cabeçalho `X-Organization-ID` e é conferida com o vínculo da pessoa; em produção, as rotas autenticadas dos módulos recusam requisições sem ela; as públicas identificam a clínica pelo endereço, token ou chave do link;
- `test_role_leaks.py` e `test_cross_tenant_writes.py`, em `backend/apps/core/tests/`, tentam ler os dados de uma clínica a partir de outra e escrever nas rotas com um id dela no caminho; rotas públicas e referências só no corpo ficam fora;
- no Django Admin, o superusuário vê todas as organizações, por isso esse acesso deve ser restrito;
- a lista completa de papéis e capacidades está na [matriz de permissões por organização](../17-referencia/matriz-de-permissoes.md).

[Voltar](README.md)
