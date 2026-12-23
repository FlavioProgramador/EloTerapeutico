# Riscos residuais

Revisado em 23/11/2026 contra o código da branch `claude/project-audit-graphify-6de8b2`.

| Risco | Severidade indicativa | Situação | Tratamento recomendado |
| --- | --- | --- | --- |
| Verificação em duas etapas desligada por padrão | Baixa/Média | Implementada; cada clínica decide se exige | ligar em Configurações › Equipe. Quem perder o celular e os códigos de recuperação depende do suporte: ainda não há tela para remover o TOTP de outra pessoa |
| Retenção e descarte não automatizados | Alta regulatória | Pendente | política + jobs + aprovação |
| Backup/restauração não codificados | Alta | Operacional | serviço gerenciado e exercícios |
| Storage local permitido em prod | Alta | Configurável | `PRIVATE_MEDIA_STORAGE_REQUIRED=True` com Azure privado |
| Antivírus de anexos | Média/Alta | Implementado, depende de configuração | ClamAV (`CLINICAL_UPLOAD_SCANNER_BACKEND=clamd`); sem ele os anexos ficam em quarentena |
| IP do cliente atrás do BFF | Alta se não configurado | Implementado, depende de configuração | `BFF_PROXY_SECRET` e `BFF_CLIENT_IP_HEADER`; sem eles o rate limit vale para o site inteiro |
| Auditoria fail-open | Média | Aceito no código, com alerta | a primeira falha de cada hora gera log `CRITICAL` (Sentry) e e-mail para `AUDIT_ALERT_EMAILS`; o painel do admin mostra as falhas das últimas 24 h. Falta trilha externa |
| Cobertura de auditoria incompleta | Média | Possível | inventário por endpoint |
| CSP do Django com `'unsafe-inline'` | Baixa | Conhecido | vale só para o admin e as páginas servidas pelo Django; o app inteiro passa pelo Next |
| Admin/SQL Explorer | Alta | Implementado | restrição, MFA, menor privilégio; SQL Explorer proibido em produção |
| Webhook sem token em dev | Alta se exposto | Dev only | nunca publicar dev settings |
| Frontend com testes limitados | Média | Pendente | unit/integration/E2E |
| Muitos ignores de mypy | Baixa/Média | Conhecido | redução incremental |
| Dependência de Asaas | Média | Aceito | retry, reconciliação e alertas |
| Lia envia texto a um provedor de IA externo | Alta sem contrato | Implementada, desligada por padrão | contrato e garantia de não retenção antes de dados reais; toda saída revisada pelo terapeuta |

Resolvidos e retirados da lista:

- CSP do frontend com `'unsafe-inline'` em scripts: `src/proxy.ts` gera um nonce a cada requisição e a política (`src/lib/security/csp.ts`) usa `'nonce-…'` com `'strict-dynamic'`. Handlers inline (`onerror=`, `onclick=`) em HTML vindo de fora ficam bloqueados. Estilos ainda aceitam `'unsafe-inline'`, e todas as páginas passaram a ser renderizadas por requisição, condição do nonce;
- tokens acessíveis ao JavaScript: access e refresh ficam em cookies HttpOnly gravados pelo BFF, com CSRF double-submit;
- ausência de tenant: organizações, membros, papéis e convites em `apps/organizations`;
- documentação da API pública em produção: `API_DOCS_ENABLED` é forçado `False`;
- enumeração de contas pelo tempo do reset de senha: o envio passou para o Celery;
- containers como root: as imagens de produção rodam com usuário sem privilégios;
- conta só com senha: verificação em duas etapas (TOTP) disponível, inclusive para login com Google/Microsoft;
- cadastro sem confirmação de e-mail: link de confirmação no cadastro por senha. Até confirmar, a pessoa não envia convites de equipe nem mensagens a pacientes;
- verificação em duas etapas sem política de equipe: a clínica pode exigi-la de quem acessa prontuário, e o backend confere a cada pedido.

Severidade é uma triagem técnica, não uma avaliação formal. Reavalie com contexto de implantação, volume, exposição e controles compensatórios.

[Voltar](README.md)
