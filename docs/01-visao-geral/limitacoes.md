# Limitações e riscos conhecidos

Este documento registra somente limitações ainda vigentes. Relatórios históricos podem descrever estados anteriores e não devem substituir o código, as migrations, os testes e as matrizes canônicas.

## Arquitetura e acesso

1. **O tenant explícito existe e o isolamento tem verificação automática, mas não prova tudo.** `apps.organizations` implementa organizações, memberships, contexto ativo e autenticação tenant-aware. A partir de outra clínica, um teste lê as rotas `api/v1` (incluindo downloads de anexos, exports clínicos e notas fiscais) e outro tenta escrever nas que têm um id da clínica-alvo no caminho, com corpo vazio. Ficam fora as rotas `public/`, de login social, de logout e de streaming, e as escritas que citam outra clínica só no corpo. As automações agendadas são testadas com duas clínicas e `audit_tenant_integrity` roda no CI sobre dados semeados. O que ficou fora desses testes, os caches e as integrações externas ainda dependem de revisão por módulo.
2. **Access e refresh tokens são protegidos por cookies HttpOnly no BFF**, mas XSS ainda pode executar ações em nome do usuário. As páginas usam CSP com nonce em `script-src`; estilos inline ainda são aceitos. Sanitização, dependências atualizadas, CSRF e revisão de frontend permanecem obrigatórios.
3. **O proxy do Next.js não substitui autorização backend.** A navegação pode usar sinais de sessão, mas role, assinatura, tenant e permissão de objeto devem ser confirmados pelo Django.
4. **A rota legada de Billing em `/api/billing/` vem desligada, mas o código continua no repositório.** Só liga com `BILLING_LEGACY_ROUTE_ENABLED=true` ([regras](../07-api/deprecacao-billing-legado.md)).
5. **Os fluxos E2E atuais cobrem autenticação, gateway indisponível, entrada na telemedicina, agenda, agendamento online, financeiro, documentos e sua assinatura, evoluções do prontuário, portal do paciente, assinatura do Elo com o Asaas simulado e isolamento entre duas clínicas** (dona e recepção tentando abrir dados da outra clínica pela BFF e pela tela de pacientes). Ainda não cobrem o plano terapêutico, a criação de formulários, Lia, comunicações, todos os papéis e o uso no celular além das telas de acesso e do portal.

## Dados e arquivos

6. **Storage local não é adequado para produção clínica.** O settings de produção pode exigir Azure Blob privado, porém a infraestrutura, as permissões e a restauração precisam ser validadas no ambiente implantado.
7. **Uploads clínicos possuem validação estrutural, quarentena e scanner configurável em modo fail-closed.** O código tem integração com ClamAV, e o `manage.py check` acusa erro em produção sem ela. O arquivo não é liberado quando o scanner está indisponível; ainda falta comprovar um ClamAV ativo em staging e produção.
8. **Existem limpezas específicas para quarentena, exports, tokens e notificações**, mas não há uma política institucional global de retenção e descarte comprovada para todos os domínios.
9. **Rotação de chave criptográfica exige procedimento operacional.** O comando `reencrypt_fields` regrava os dados com a chave nova, mas a troca completa e o rollback precisam ser ensaiados.

## Integrações e operação

10. **Webhook Asaas sem token pode ser aceito apenas em desenvolvimento controlado.** Produção rejeita inicialização sem segredo forte, mas idempotência, replay e reconciliação devem continuar validados em sandbox.
11. **Quatro e-mails ainda são enviados dentro da requisição**: o código da assinatura de documentos, as boas-vindas do cadastro e os avisos internos de exclusão de conta e de encerramento de clínica. Com o SMTP lento, essas ações demoram mais. Redefinição de senha, confirmação de e-mail e comunicações já usam a fila.
12. **Filas assíncronas dependem de Redis, quatro workers e Celery Beat.** Sem esses processos, jobs permanecem pendentes ou entram em recuperação.
13. **Backup, restauração, monitoramento e alertas dependem da infraestrutura.** O código oferece health checks, logs JSON, Sentry opcional e alerta de falha da auditoria, mas isso não garante que alguém esteja sendo avisado.
14. **Não há comprovação de deploy ativo no Azure** no repositório.
15. **Telemedicina possui áudio e vídeo com LiveKit, E2EE, convites e webhooks**, mas continua desativada por padrão e depende de HTTPS/WSS, credenciais, webhook público protegido e smoke test em staging.
16. **A Lia, assistente de IA, está implementada, mas depende de um provedor externo.** Fica desligada até configurar provedor e chave (OpenRouter, Groq, Gemini ou outra API compatível com a da OpenAI). Nas telas, o sistema remove CPF, telefone e e-mail e troca por marcadores os nomes de pacientes que reconhece no cadastro, mas o restante do texto sai para o provedor. Só são reconhecidos os pacientes que a pessoa pode ver: o nome de um paciente de outro terapeuta, ou escrito diferente do cadastro, sai como foi digitado. Antes do uso com dados reais, faltam contrato, garantia de não retenção e validação do modelo escolhido. O rascunho de evolução e o resumo de anamnese só funcionam se o dono da clínica os ligar. O endpoint antigo de resumo no prontuário continua respondendo como não configurado.

## Qualidade

17. Na CI de 23/12/2026 do PR 545 (commit `4cc6b1b9`), a primeira aprovada com a suíte em PostgreSQL, os testes do backend cobriram **83,16% das linhas** (79,53% contando também os desvios), com 1.971 aprovados. O número pertence ao commit e ao ambiente medidos, não constitui garantia permanente.
18. Na CI da `main` de 23/12/2026 (commit `1a011340`), os 284 testes do frontend cobriram 97,78% das linhas dos 48 arquivos que eles importam. Isso não representa os 590 arquivos `.ts` e `.tsx` de `frontend/src`: componentes e hooks dependem principalmente dos testes E2E.
19. Na mesma execução, o ESLint apontou **88 avisos** e nenhum erro. Os mais comuns são efeitos com atualização síncrona de estado (27), variáveis não utilizadas (26) e `any` (20). O CI ainda não usa `--max-warnings=0`.
20. O `mypy` contém exclusões e um override amplo com `ignore_errors`, reduzindo a garantia de tipagem integral.
21. O CI principal testa em PostgreSQL 15 desde o PR 545, de 23/12/2026; antes, a suíte rodava em SQLite, que ignora travas de linha. Localmente, o padrão continua sendo SQLite, e `TEST_DATABASE_URL` troca o banco. Carga, failover e alta concorrência ainda exigem ambiente dedicado.

## Produto e conformidade

22. Recursos de IA não devem produzir diagnóstico, prescrição ou decisão clínica autônoma.
23. A conformidade LGPD depende de processos humanos, contratos, base legal, retenção, atendimento ao titular e segurança operacional.
24. **Portal do paciente e agendamento online estão implementados, mas não foram validados com pacientes reais.** A entrada no portal depende do canal de e-mail da clínica. No agendamento online, a proteção contra abuso é o limite por IP, um campo-armadilha e o código por WhatsApp, que é opcional; não há CAPTCHA.
25. Integrações externas somente podem ser classificadas como operacionais após validação em sandbox ou staging com credenciais próprias.
26. **O plano contratado vale em todos os módulos, com exceções na conta dos limites.** Financeiro, Formulários, Documentos, Agenda e Prontuário fora do plano ficam só para leitura, Relatórios detalhados ficam bloqueados e o limite de pacientes vale em toda forma de cadastro ([regras](../05-modulos/billing/README.md#recursos-e-limites-por-plano)). O armazenamento soma documentos clínicos e anexos de evolução, mas não fotos, logos, notas fiscais nem PDFs gerados, cujo tamanho não é gravado. Lia, telemedicina e comunicações usam regras próprias, fora do ponto central.
27. **A assinatura de documentos é eletrônica simples, sem certificado ICP-Brasil.** A prova é o registro do próprio Elo, e quem controla o e-mail do cadastro consegue assinar. O traço no PDF é só a aparência. Recibos saem com a linha do profissional em branco. Não há várias pessoas no mesmo documento nem página pública de conferência.

[Voltar](README.md)
