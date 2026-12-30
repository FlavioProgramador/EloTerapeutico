# Portal do paciente

Em `/portal`, o paciente vê num só lugar:

- as próximas sessões;
- as cobranças em aberto;
- os formulários a responder;
- os documentos que a clínica enviou.

Não há senha: a entrada é por link mágico enviado ao e-mail do cadastro.

## Entrada

1. O paciente informa o e-mail em `/portal`.
2. A resposta é sempre a mesma, exista ou não o cadastro, para não revelar quem é paciente.
3. Para cada cadastro com aquele e-mail (até 5, um por clínica), o sistema envia um link `/portal/entrar?token=...`.
4. O link vale **20 minutos** e funciona **uma vez**. Ao abri-lo, a página troca o link por uma sessão de **12 horas** e tira o token da URL.
5. "Sair" encerra a sessão no servidor.

Os tokens (`PatientPortalAccess`) ficam no banco só como hash SHA-256. Uma sessão é de um cadastro, ou seja, de um paciente numa organização, e só enxerga os dados dele.

## Sessão no navegador

- A sessão fica num cookie **httpOnly**, `elo_portal` (SameSite=Lax, Secure em produção). O JavaScript da página não tem acesso a ele.
- As rotas do Next em `/api/portal/*` conferem a origem e repassam o token ao Django no cabeçalho `X-Portal-Session`.
- O portal não usa os cookies, o CSRF nem o JWT da equipe.

## O que aparece

| Seção | Regra |
|---|---|
| Próximas sessões | Agendadas ou confirmadas, dos próximos 90 dias |
| Cobranças em aberto | Receitas pendentes ou parciais do paciente. O botão "Pagar" só aparece com o Mercado Pago conectado |
| Formulários | Rascunhos que a clínica **já enviou** ao paciente (com link de acesso emitido) |
| Nova sessão | Só quando quem atende o paciente tem agendamento online aberto e aparece na página da clínica |
| Pedidos de horário | Os que esperam a clínica e os recusados nos últimos 7 dias, com o recado |
| Tarefas | O que o terapeuta enviou pela aba Tarefas do prontuário: abertas e as feitas nos últimos 30 dias |
| Documentos para assinar | Pedidos de assinatura em aberto para o próprio paciente (o do responsável legal não aparece) |
| Documentos | Documentos concluídos que a clínica **já enviou** ao paciente ou que ele assinou |

Nada que a clínica não tenha mandado aparece no portal.

## Ações

Cada ação pede ao backend um link público do tipo que a clínica já usa. O backend só emite o link depois de confirmar que o item é do paciente da sessão.

| Ação | Link |
|---|---|
| Confirmar ou remarcar | `confirm_appointment`: página de resposta da sessão |
| Pagar | `payment`: página do pagamento online |
| Responder formulário | `form_access` |
| Baixar documento | `document_access` (vale 1 hora) |
| Ler e assinar | `document_signature` (vale 24 horas) |

### Marcar sessão

`portal/slots/` mostra sete dias por vez e `portal/book/` cria um `OnlineBookingRequest`, com as mesmas regras da página pública (grade, antecedência, alcance, expediente e aprovação manual ou automática). As diferenças:

- o paciente vem da sessão do portal, então não há nome, telefone nem código para digitar;
- só aparece a agenda do próprio terapeuta;
- somem os horários em que o paciente já tem sessão com outro profissional;
- cabem até 2 pedidos à espera e 4 pedidos em 24 horas.

O pedido aparece para a equipe junto dos demais, na agenda.

### Tarefas

O paciente lê, marca como feita e deixa um comentário de até 2.000 letras (`portal/task/`, `{"id", "done", "comment"}`). Pode corrigir ou desfazer enquanto a tarefa estiver no portal. Quem enviou recebe um aviso no sino, sem nome nem conteúdo. A tela avisa que o comentário não é lido na hora.

A página do portal só navega para caminhos `/comunicacoes/acao/...` do próprio site.

## API (pública, com limite por IP)

| Método | Rota | Limite |
|---|---|---|
| POST | `/api/v1/public/communications/portal/request-link/` | 5/min e 30/h por IP; 3 a cada 15 min por e-mail |
| POST | `/api/v1/public/communications/portal/exchange/` | 10/min |
| GET | `/api/v1/public/communications/portal/me/` | 60/min |
| POST | `/api/v1/public/communications/portal/action/` | 30/min |
| POST | `/api/v1/public/communications/portal/logout/` | — |

O link de entrada é enviado pelo canal de e-mail da organização. Sem o canal ativo, nenhum e-mail sai e o paciente não consegue entrar.
