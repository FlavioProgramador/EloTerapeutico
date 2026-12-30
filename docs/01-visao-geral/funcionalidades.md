# Funcionalidades

"Implementada" quer dizer que o fluxo existe no código com testes automatizados. Não quer dizer que foi validada em produção.

## ✅ Implementadas

### Identidade e acesso

- cadastro, login, logout e confirmação de e-mail;
- sessão em cookies HttpOnly, com access e refresh tokens JWT, rotação e blacklist;
- lista de sessões ativas, com encerramento remoto;
- verificação em duas etapas por aplicativo autenticador, com códigos de recuperação;
- alteração e redefinição de senha;
- bloqueio temporário após falhas consecutivas;
- exportação dos dados da conta e pedido de exclusão, analisado por uma pessoa.

### Organização e equipe

- organizações com isolamento entre clínicas;
- papéis de proprietário, administrador, terapeuta, recepcionista, financeiro e somente leitura;
- convites, onboarding, dados da clínica, feriados e perfil profissional.

### Operação clínica

- cadastro, importação por CSV e arquivamento lógico de pacientes;
- link para o próprio paciente preencher o cadastro;
- responsáveis legal e financeiro;
- consultas, recorrências, pacotes, salas, bloqueios e lista de espera;
- calendários externos por link iCal;
- agendamento online em página pública, com aprovação manual ou automática;
- evoluções com janela de edição de 48 horas;
- aditivos, versões, anamnese, metas e plano terapêutico;
- sessão marcada pelo paciente no portal;
- tarefas de casa enviadas ao portal, com resposta do paciente;
- formulários enviados ao paciente e escalas PHQ-9 e GAD-7, com pontuação e faixa publicada, sem interpretação;
- exportações clínicas em fila persistida no banco.

### Administração e receita

- receitas, despesas, pagamentos parciais, mensalidades recorrentes e repasses;
- recibos em PDF e arquivo para o Carnê-Leão;
- modelos e documentos gerados, com assinatura eletrônica simples do paciente ou do responsável legal (desenhada ou com o nome em letra cursiva) e a assinatura do profissional, quando ele escolhe incluí-la;
- relatórios e indicadores por domínio;
- recursos e limites conforme o plano da clínica, com leitura mantida fora do plano ([limitação 26](limitacoes.md));
- notificações internas, WhatsApp manual, modelos e automações de mensagem;
- auditoria, com alerta quando a gravação falha, e backoffice Unfold;
- página de suporte e contadores de visita do site, sem identificar o visitante.

## 🟡 Dependentes de credencial, infraestrutura ou validação

- **portal do paciente:** mostra sessões, cobranças, formulários e documentos já enviados. A entrada é por link no e-mail, então depende do canal de e-mail da clínica;
- **Lia, assistente de IA:** escreve rascunhos, consulta dados do consultório e propõe ações que o terapeuta confirma. Fica desligada até configurar provedor e chave. O rascunho de evolução e o resumo de anamnese também precisam ser ligados pelo dono da clínica. A Lia não faz diagnóstico;
- **assinatura do Elo pelo Asaas:** exige credenciais e webhook; cartão de crédito ainda não está habilitado na tela;
- **pagamento online de sessões:** exige a conta Mercado Pago de cada clínica;
- **telemedicina:** áudio e vídeo com LiveKit, desligada por padrão. Exige credenciais, HTTPS/WSS e validação de privacidade;
- **documentos e anexos clínicos:** passam por validação e quarentena. Sem um ClamAV acessível, o arquivo não é liberado;
- **storage Azure:** é exigido por padrão nas configurações de produção, mas o repositório não comprova conta ou container implantado;
- **e-mail:** console no desenvolvimento e SMTP configurável em produção;
- **WhatsApp Business (API da Meta) e SMS (Twilio):** integrações escritas, sem comprovação de uso com credenciais reais;
- **login com Google e Microsoft:** só aparece com credenciais configuradas;
- **observabilidade:** logs JSON, health checks e Sentry opcional. O repositório não comprova monitoramento ativo.

## 🔴 Não comprovadas

- política automática de retenção e descarte de dados;
- backup e restauração automatizados pelo repositório;
- gestão de consentimento jurídico completa;
- implantação em produção.

[Voltar](README.md)
