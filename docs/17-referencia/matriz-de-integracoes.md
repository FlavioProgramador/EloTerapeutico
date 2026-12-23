# Matriz de integrações

A coluna **Status** distingue interface, implementação, configuração e validação operacional. Nenhuma integração externa deve ser apresentada como operacional somente pela presença de código.

| Serviço | Finalidade | Módulos consumidores | Dados envolvidos | Configuração | Status | Riscos e pendências |
| --- | --- | --- | --- | --- | --- | --- |
| Asaas | Checkout, cobrança, assinatura, webhooks e reconciliação | Billing SaaS | Identidade de cobrança, valores, status e IDs externos; sem dados clínicos | `ASAAS_API_KEY`, `ASAAS_BASE_URL`, `ASAAS_WEBHOOK_TOKEN` | 🟠 implementação presente; staging pendente | Credencial, URL de sandbox em produção, webhook falso, duplicidade, indisponibilidade e divergência de conciliação |
| Mercado Pago | Pagamento online de cobranças (Checkout Pro), estornos e contestações | Financeiro clínico e Portal do paciente | Nome da clínica, título, valor e identificador da cobrança, e URL de retorno com o token do link de pagamento do paciente; sem prontuário | Por clínica: Access Token e, opcional, assinatura secreta do webhook. `BACKEND_PUBLIC_URL` em HTTPS para o webhook | 🟠 implementado e testado com a API simulada; exige a conta de cada clínica e validação com credenciais de teste | Webhook sem assinatura cadastrada é aceito, mas a baixa só ocorre após consulta à API do Mercado Pago. O token na URL de retorno dá a quem o tiver acesso à página daquele pagamento (primeiro nome, clínica, título, valor, vencimento e situação) até o link vencer, em até 30 dias; não abre prontuário nem outras cobranças. Estorno de cobrança paga em partes exige ajuste manual |
| LiveKit | Áudio e vídeo WebRTC, salas, tokens e webhooks | Agenda e Telemedicina | Mídia em trânsito e identificadores técnicos; dados clínicos não devem ir em identity/metadata | URL WSS, API key, API secret, webhook e parâmetros de E2EE | 🟠 implementação presente; desativada por padrão | HTTPS/WSS, E2EE, consumo, expiração, assinatura do webhook, contrato e smoke test em staging |
| Azure Blob Storage | Documentos, anexos e mídia privada | Prontuário, Documentos, Relatórios e exports | Arquivos clínicos e administrativos | Connection string, container, expiração e política de storage privado | 🟠 configurável; infraestrutura não comprovada | Container público, segredo, retenção, URLs longas, exclusão e restauração. O código auditado usa connection string; identidade gerenciada não está comprovada |
| SMTP/SendGrid | Recuperação de senha, convites e comunicações | Usuários, Organizações e Comunicações | E-mail, assunto, conteúdo administrativo e links temporários | Backend, host, porta, usuário, senha, TLS e remetente | 🟠 configurável; desenvolvimento usa console | Reputação, entrega, indisponibilidade, enumeração e token em logs |
| WhatsApp manual | Preencher mensagem e delegar envio ao aplicativo | Comunicações | Telefone e conteúdo administrativo mínimo | Não usa credencial de API; gera `wa.me` | ✅ implementado com confirmação humana | Abertura não comprova envio, entrega ou leitura; erro humano e exposição no dispositivo |
| WhatsApp Cloud API (Meta) | Canal oficial: texto, modelos aprovados e código de verificação do agendamento | Comunicações e Agendamento público | Telefone, modelo e conteúdo administrativo permitido | Por clínica, na tela de canais: ID do número, número, token de acesso e token de verificação; segredo do aplicativo é opcional | 🟠 envio implementado e testado com a API simulada; uso com credenciais reais não comprovado | O webhook recebe um formato próprio do Elo e não atende ao da Meta, então o status de entrega não volta. Fora da janela de 24 h, só modelos aprovados chegam. Consentimento, opt-out e custo |
| SMS (Twilio) | Canal alternativo de lembrete | Comunicações | Telefone e mensagem administrativa curta | Por clínica, na tela de canais: Account SID, Auth Token e número remetente | 🟠 envio implementado; uso com credenciais reais não comprovado | O aviso de status da Twilio não é processado. Custo, consentimento, limite de caracteres e conteúdo sensível |
| PostgreSQL | Persistência, locks, constraints, auditoria e estados duráveis | Todos os domínios | Dados do sistema | `DATABASE_URL` e configuração do serviço | ✅ implementação principal | Acesso, backup, restauração, migração, locks, concorrência e disponibilidade |
| Redis | Broker, resultados temporários, cache e rate limit | Celery, backend e segurança | IDs técnicos, mensagens de task, chaves de cache; sem conteúdo clínico completo | `REDIS_URL`, `REDIS_RESULT_URL`, URLs Celery e senha | ✅ local / obrigatório em produção | Indisponibilidade, autenticação, persistência, rede, TTL e backlog |
| Celery | Exportações, uploads, comunicações, billing e manutenção | Records, Communications, Billing e Scheduling | IDs de jobs e payloads técnicos mínimos | Broker, result backend, quatro workers e Beat | ✅ implementação presente | Jobs presos, duplicidade, timeout, idempotência, observabilidade e dimensionamento |
| ClamAV | Análise antimalware de anexos clínicos e notas fiscais em PDF | Prontuário e Financeiro clínico | Conteúdo dos arquivos, enviado ao servidor ClamAV | `CLINICAL_UPLOAD_SCANNER_BACKEND=clamd`, `CLAMAV_HOST` e `CLAMAV_PORT` | 🟠 implementado e testado com um servidor simulado; o Compose não inclui o serviço e nenhum ClamAV ativo é comprovado | Sem ele, os anexos ficam em quarentena e o PDF da nota é recusado. O `manage.py check` acusa erro em produção. Atualização das assinaturas e disponibilidade |
| WeasyPrint | Geração de PDF | Records, Documents, Reports e Finances quando aplicável | Conteúdo renderizado no arquivo | Biblioteca Python e dependências Pango | ✅ implementado | SSRF, recursos externos, fontes, custo de CPU e falha nativa |
| OpenAPI/drf-spectacular | Contrato e documentação da API | Backend, frontend e integrações | Metadados de endpoints e schemas | Settings e comando `spectacular` | ✅ implementado | Divergência de contrato, exemplos sensíveis e exposição excessiva |
| GitHub Actions | CI, testes, segurança, imagens e documentação | Engenharia | Código, logs e dados sintéticos | Workflows e secrets do GitHub | ✅ implementado para validação | Artefatos com token/cookie, permissões excessivas, dependências de Actions e falsa impressão de deploy |
| Playwright | E2E de autenticação e gateway | Frontend/BFF | Usuários sintéticos, cookies de teste e respostas controladas | Pacote isolado, Chromium e workflow | ✅ implementado | Flakiness, artefatos sensíveis e dependência do ambiente completo |
| Django Admin/Unfold | Operação e suporte interno | Todos os apps registrados | Dados administrativos e clínicos conforme permissão | Superusuário, permissions e settings | ✅ implementado / ⚠️ operacional | Acesso privilegiado, least privilege, auditoria e exposição de dados |
| Provedor de IA da Lia | Rascunhos, consultas ao consultório e propostas de ação confirmadas pelo terapeuta | Lia | Texto digitado e dados consultados. CPF, telefone e e-mail são removidos do texto digitado. Nomes de pacientes cadastrados viram marcadores na conversa, no rascunho de evolução e no resumo de anamnese, mas não no formato antigo do chat (`messages` em `/assistant/chat/`), que nenhuma tela usa e a API ainda aceita. O restante do texto sai para o provedor | `ASSISTANT_PROVIDER`, `ASSISTANT_API_KEY`, `ASSISTANT_MODEL` e `ASSISTANT_BASE_URL` (OpenRouter, Groq, Gemini ou API compatível com a da OpenAI) | 🟠 implementado; desligado por padrão | Contrato e garantia de não retenção, prompt injection, custo, alucinação e revisão humana. Não usar para diagnóstico ou decisão clínica |

## Fluxos de webhook

Webhooks externos devem:

1. validar autenticação ou assinatura;
2. evitar leitura integral desnecessária do payload em logs;
3. persistir evento e identificador externo;
4. aplicar idempotência;
5. responder rapidamente;
6. executar trabalho pesado de forma assíncrona;
7. registrar erro sanitizado;
8. permitir retry controlado e reconciliação.

## Dados clínicos

- gateways de pagamento não devem receber prontuário, diagnóstico, anamnese ou evolução;
- canais administrativos devem usar conteúdo mínimo;
- metadata de LiveKit deve conter identificadores opacos, não conteúdo clínico;
- logs e artefatos do CI usam somente dados sintéticos;
- storage clínico deve ser privado e ter política de retenção.

## Regras operacionais

1. nenhuma integração configurável deve ser apresentada como operacional sem teste em staging;
2. credenciais e payloads sensíveis não podem aparecer em logs, relatórios ou artefatos;
3. webhooks usam autenticação, idempotência, auditoria e retentativas;
4. LiveKit permanece desligado por padrão até configuração completa;
5. WhatsApp Cloud e SMS permanecem inativos até a clínica informar as credenciais;
6. falha externa deve produzir mensagem pública sanitizada;
7. cada integração deve ter timeout, métricas, alertas e runbook;
8. contratos com operadores e requisitos de privacidade precisam de avaliação própria.

[Voltar](README.md)
