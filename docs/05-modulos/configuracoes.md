# Configurações

## Visão geral

A tela `/dashboard/configuracoes` reúne o que é da pessoa (perfil, horários, sessões e avisos) e o que é da clínica (dados, equipe, cadastros, agendamento online, WhatsApp, documentos, repasses, nota fiscal e Lia).

A "comunicação interna" são avisos e notificações no sistema. Não há chat entre profissionais.

## Implementação

O módulo concentra:

- perfil profissional;
- dados do consultório;
- regras de agenda;
- horários de atendimento;
- avisos internos;
- preferências de notificações;
- sessões autenticadas;
- alteração de senha;
- acesso à saúde das integrações.

## Propriedade dos dados

Dados da clínica pertencem à organização (`apps.organizations`) e exigem a permissão correspondente; veja "Clínica, agenda e feriados" e as seções seguintes. São da pessoa, e valem em todas as clínicas dela:

- perfil do usuário autenticado;
- `PracticeSettings`, em relação `OneToOne` com a conta;
- horários de atendimento;
- sessões;
- preferências de notificação.

O frontend nunca envia o identificador de proprietário. O backend resolve a pessoa por `request.user` e a clínica pela organização ativa.

## Endpoints

| Método | Endpoint | Uso |
| --- | --- | --- |
| GET/PATCH | `/api/v1/auth/me/` | Perfil profissional |
| GET/PATCH | `/api/v1/auth/settings/` | Consultório, agenda e comunicação interna |
| GET/POST | `/api/v1/auth/working-hours/` | Horários de atendimento |
| PATCH/DELETE | `/api/v1/auth/working-hours/{id}/` | Alteração de horário próprio |
| GET | `/api/v1/auth/sessions/` | Sessões ativas |
| POST | `/api/v1/auth/sessions/{public_id}/revoke/` | Revogação de sessão própria |
| POST | `/api/v1/auth/password/change/` | Alteração de senha e revogação das sessões |

## Regras aplicadas à agenda

As configurações deixam de ser apenas visuais:

- `appointment_interval_minutes` altera o passo entre horários sugeridos;
- `minimum_booking_notice_hours` bloqueia novos agendamentos sem antecedência;
- `allow_overbooking` remove apenas o conflito do profissional, preservando conflitos de paciente, sala e bloqueios;
- os horários de atendimento delimitam a disponibilidade;
- duração, valor e modalidade padrão são disponibilizados pelo perfil.

A preferência pessoal `consider_holidays` é gravada, mas nenhuma regra a usa. Quem controla feriados é o cadastro da clínica (`ClinicHoliday`), descrito adiante.

## Comunicação interna

A seção controla o canal de avisos internos:

- habilitação do canal;
- prévia de mensagem;
- marcação ao abrir;
- preparação para menções;
- horário de silêncio;
- política de comunicação.

Essas opções não criam um chat de equipe. A interface informa essa limitação para não prometer uma capacidade inexistente.

## Segurança

- BFF e cookies HttpOnly preservados;
- mutações protegidas por CSRF;
- nenhuma preferência é salva em `localStorage` ou `sessionStorage`;
- sessões expõem apenas `public_id`, agente, datas e indicador da sessão atual;
- refresh token e JTI nunca são retornados;
- atualizações são auditadas;
- objetos de outro usuário não são retornados.

## Frontend

A feature está organizada em:

```text
frontend/src/features/settings/
├── sections/          # uma seção por assunto (clínica, equipe, documentos, Lia...)
├── components/        # peças comuns e painéis de segurança e privacidade
├── settings-page.tsx
├── settings.service.ts
├── types.ts
└── use-settings.ts
```

Componentes visuais não acessam Axios diretamente. Estado remoto e invalidação são controlados pelo TanStack Query.

## Clínica, agenda e feriados

Dados que valem para toda a equipe ficam em `organizations.ClinicProfile` (um por organização) e `organizations.ClinicHoliday`. Nome, razão social, documento, contato e fuso continuam em `Organization`.

- A migration `organizations.0003_copy_clinic_data` copia os dados do proprietário e não apaga `PracticeSettings`. A logo copiada aponta para o mesmo arquivo, que só é excluído quando ninguém mais o usa.
- Leitura: `organization.view`. Escrita: `organization.manage_settings`. Banco: `finances.manage`, exceto terapeuta; criptografado, `no-store` e fora da auditoria.
- O registro profissional é do próprio usuário. O CPF fica em `PracticeSettings.document` e alimenta recibos e Carnê-Leão; não se confunde com o documento da clínica.
- Mudar a UF define o fuso; escolher o fuso à mão prevalece.
- O funcionamento da clínica é o expediente de quem não configurou o próprio. O intervalo e os limites da grade valem para todos.

### Alertas ao agendar

Conflito de profissional, paciente ou sala, e feriado com alerta, respondem 400 com `confirmation`. O cliente mostra o texto e reenvia com `confirm_alerts: true`. Com `alert_conflicts` desligado, conflitos são salvos sem perguntar. Bloqueio de agenda nunca é liberado. `allow_overbooking` libera só o profissional. Em séries, todas as datas são conferidas quanto a feriados; conflitos e expediente das ocorrências seguintes seguem `recurrence_conflict_strategy`. Feriado fechado some da agenda online e dos horários sugeridos. Lia, lista de espera e pedidos online não confirmam alertas sozinhos. Testes: `apps/organizations/tests/test_clinic.py`.

## Cadastros

| Cadastro | Modelo | Vê | Altera |
| --- | --- | --- | --- |
| Tipos de atendimento | `scheduling.ServiceType` | agenda ou financeiro | `organization.manage_settings` |
| Convênios e valores | `scheduling.HealthInsurance`, `InsurancePrice` | agenda, pacientes ou financeiro | `organization.manage_settings` |
| Salas | `scheduling.Room` | agenda | gestão; terapeuta altera só as próprias |
| Categorias de despesa | `finances.ExpenseCategory` | `finances.view` | financeiro, exceto terapeuta |
| Fornecedores | `finances.Supplier` | `finances.view` | financeiro, exceto terapeuta |

- Organizações novas recebem os cadastros iniciais por `organizations.receivers`; as existentes, por migration. Nenhum valor vem preenchido.
- Nome é único na organização. Remover um registro em uso ou do sistema só o desativa.
- A sessão guarda `service_type` e continua com `appointment_type`; a despesa guarda `expense_category` e continua com `category`. Relatórios e filtros usam os códigos.
- O paciente guarda o nome do convênio. Renomear o convênio atualiza os pacientes da clínica.
- `scheduling/booking-suggestion/` sugere o valor nesta ordem: convênio e tipo, paciente, tipo, padrão do profissional. A duração vem do tipo.
- Sala sem responsável é da clínica. Sala virtual aceita só sessões online ou híbridas e não gera conflito.
- Banco do fornecedor: rota própria, criptografado, `no-store` e fora da auditoria.
- Despesas antigas não são reclassificadas. Sessões criadas por pacote usam o cadastro padrão do código.

Testes: `apps/organizations/tests/test_catalogs.py`.

## WhatsApp

Configurações, WhatsApp: interruptores sobre as automações de Comunicações (`communications.services.whatsapp`). Nada vem ligado.

- Cada mensagem é uma `CommunicationAutomation` com modelo da organização (`whatsapp-*`). As automações por e-mail não mudam.
- Modo manual: o Elo prepara a mensagem em Comunicações e a pessoa envia. Modo API: exige canal conectado e plano com WhatsApp.
- A Meta só aceita mensagem iniciada pela clínica com modelo aprovado. O nome do modelo fica em `WhatsAppSettings.meta_templates`; sem ele, sai texto livre, entregue só a quem escreveu nas últimas 24 horas.
- Desligar ou mudar texto, antecedência ou modo retira da fila o que ainda não saiu. O que já saiu não se repete.
- Aniversário: das 9h às 20h no fuso da clínica, uma vez por ano. Cobrança: responsável financeiro, responsável legal ou paciente, nesta ordem, com antecedência por clínica.
- Aviso de cancelamento: só ao cancelar uma sessão, se a pessoa marcar. Não leva o motivo. Aviso de ausência à clínica: só no modo API, sem nome nem recado do paciente.
- A fila de lembretes por sessão da agenda (`AppointmentReminder`) continua existindo e é independente.

## Agendamento online da clínica

Configurações, Agendamento online (`scheduling.ClinicBookingPage`). Sem registro, a página funciona como antes.

- Endereço próprio opcional; o original continua valendo e tem precedência. Organização nova não recebe slug já usado por uma página.
- Regras da clínica só apertam as do profissional (antecedência e alcance). A aprovação pode ser de cada profissional, sempre manual ou automática. Esconder um profissional não muda a agenda dele.
- CPF: opcional, validado e criptografado no pedido; guardado só se a clínica exigir. Política: aceite obrigatório e datado.
- Código por WhatsApp: 6 números, 10 minutos, 5 tentativas, uso único, com limites por telefone, clínica e IP. O banco guarda só resumos do telefone e do código. Exigido e sem canal, a página não aceita pedidos.
- Logo, banner e cores públicos só enquanto a página está ligada.

Testes: `apps/communications/tests/test_whatsapp_settings.py` e `apps/scheduling/tests/test_booking_page.py`.

## Documentos

Configurações, Documentos: logo, cores, cabeçalho, fonte e rodapé dos PDFs, com a folha desenhada na hora e um PDF de exemplo pelo gerador real.

- `documents.DocumentBranding` (um por organização). Sem identidade salva, tudo sai no layout padrão.
- Vale para documentos e recibos gerados a partir de então; PDFs já gerados não mudam. Modelos com "Incluir identificação da clínica" desligado continuam no padrão. Relatórios e a exportação do prontuário não usam a identidade.
- `services/branding.py` aceita só campos conhecidos: cores `#RRGGBB`, listas fechadas de opções e textos com variáveis permitidas. Todo texto é escapado no HTML, e a logo entra embutida, reduzida e sem metadados.
- Cabeçalho e rodapé se repetem em todas as páginas; a margem é calculada pela altura deles. Os testes de layout rodam onde o WeasyPrint existe (CI e produção); no Windows são pulados e o PDF local sai simplificado.
- `documents.view` lê; `organization.manage_settings` altera.
- Nos modelos, `{{clinica.*}}` usa os dados da organização. `DOCUMENT_CLINIC_*` só cobre o que faltar.

Testes: `apps/documents/tests/test_branding.py`.

## Repasses

Regras em Configurações, Repasse; fechamentos em Financeiro, Repasses.

- Regra: percentual ou valor fixo, para um profissional ou todos, e no máximo um alvo. Vale a mais específica: paciente, convênio, tipo, profissional, padrão da clínica. Em cada nível, a regra de um profissional vence a de todos. Zero significa "sem repasse".
- Entra a sessão realizada no mês (fuso da clínica) e ainda fora de um fechamento. A base é o valor da sessão; o recebimento não é exigido. Sessão sem regra, ou com percentual sobre valor zero, aparece como aviso.
- `PayoutItem.appointment` é um para um: a sessão entra em no máximo um fechamento, com valor e regra congelados.
- Gerar de novo refaz o rascunho. Rascunho com sessão alterada não pode ser confirmado sem ser refeito.
- Confirmar cria uma despesa em Contas a pagar, na mesma transação, em nome do proprietário da clínica. Reabrir cancela a despesa não paga; com pagamento registrado, não reabre. Excluir a despesa não apaga o fechamento.
- Fechamento automático (`apps.finances.tasks.generate_payout_drafts`, também no `process_communications`): no dia escolhido monta os rascunhos do mês anterior, uma vez por mês, sem mexer em rascunho existente. Nada é confirmado.
- `finances.view` vê; gestão financeira altera; o terapeuta da equipe vê só os próprios fechamentos confirmados e não vê regras.
- Convênio ou tipo com regra é desativado, não apagado.

Testes: `apps/finances/tests/services/test_payouts.py`.

## Nota fiscal e Receita Saúde

O Elo organiza e não emite. Não guarda certificado nem senha.

- Um documento por cobrança: `FiscalDocument` é um para um com a cobrança (nota ou recibo do Receita Saúde).
- Configurações, Nota fiscal: dados da empresa (os mesmos de Clínica) e do serviço. Só ativa com o checklist completo. Alterar exige `organization.manage_settings`.
- Financeiro, Notas fiscais: recebidos do mês no fuso da clínica. Registrar nota e baixar a planilha é da gestão financeira; o terapeuta da equipe vê só as próprias cobranças, sem CPF.
- Uma nota pode cobrir várias cobranças, por isso o número se repete. Cobrança com documento não pode ser excluída; estorno ou valor alterado depois aparece como "Conferir".
- PDF de até 5 MB, conferido e verificado contra malware. Sem verificador ativo o PDF é recusado e resta o link (só https).
- Configurações, Receita Saúde: escolha de cada profissional. Só ele confirma e desfaz os próprios recibos.

Testes: `apps/finances/tests/api/test_fiscal.py`.

## Encerrar conta

`organizations.services.closure`. Só o proprietário, com a senha e o nome da clínica (conta sem senha confirma só o nome).

- Oferece antes a exportação de pacientes, financeiro e dados da conta.
- 30 dias para desistir. Nada é apagado e a clínica segue funcionando. A conclusão é manual, no Django Admin, depois do prazo.
- Cancela a renovação ao fim do período, exceto se a pessoa tem outra clínica em uso. Desistir retoma só a renovação que o pedido cancelou.
- O aviso vai para `PRIVACY_CONTACT_EMAIL`, sem nome nem motivo.

Testes: `apps/organizations/tests/test_closure.py`.

## Configure sua clínica

O cartão da Visão geral mostra seis passos, calculados em `organizations.selectors.setup` a partir dos dados da organização. Só quem tem `organization.manage_settings` vê.

| Passo | Concluído quando |
| --- | --- |
| Pacientes | há 5 pacientes |
| Agenda | há uma série, ou 3 sessões não canceladas |
| Clínica | logo, telefone e endereço (rua e cidade) preenchidos |
| Dados bancários | há PIX ou conta |
| Documentos | há um modelo próprio, não arquivado |
| Nota fiscal | nota ativada, ou CPF ou CNPJ, regime e inscrição municipal preenchidos, ou "Não emito nota" |

- A resposta traz só o progresso; nunca os dados bancários ou fiscais.
- Dispensar vale para toda a gestão. Os passos voltam em Configurações, Outras configurações.

Testes: `apps/organizations/tests/test_patient_forms_setup.py`.

## Limitações

- clínica, equipe e convites ficam em [organizações](organizacoes/README.md) (`/dashboard/configuracoes/equipe`);
- logo e avatar continuam usando os uploads já existentes, sem editor dedicado nesta entrega;
- os feriados são os que a clínica cadastra;
- verificação em duas etapas, logins conectados e autoatendimento LGPD ficam na aba Segurança e sessões;
- direitos LGPD continuam documentados e operacionalizados pelos fluxos já existentes, sem exclusão automática pela tela de configurações.
