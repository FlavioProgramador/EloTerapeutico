# Roadmap técnico recomendado

Este roadmap organiza pendências observadas; não representa compromisso de prazo. Revisto em 23/12/2026.

## Prioridade 0 — Bloqueadores para dados reais

- provisionar e validar storage privado, ClamAV, SMTP, PostgreSQL e Redis de produção;
- implantar backup, restauração testada, monitoramento e alertas;
- definir política de retenção, exclusão e resposta a incidentes;
- configurar segredos em secret manager;
- validar em sandbox ou staging os webhooks e fluxos do Asaas, do Mercado Pago e do LiveKit;
- revisar caches, integrações e rotas fora do padrão `api/v1` quanto ao isolamento entre clínicas;
- corrigir ou remover o formato antigo do chat da Lia, que não protege nomes de pacientes;
- escolher para a Lia um provedor com contrato e sem retenção de dados, ou mantê-la desligada;
- obter avaliação jurídica dos termos, da LGPD e dos contratos com operadores.

## Prioridade 1 — Qualidade e operação

- ampliar os testes E2E para prontuário, formulários, portal do paciente, Lia e assinatura;
- reduzir módulos ignorados pelo `mypy` e avisos do ESLint;
- fixar `config.settings.production` na imagem de produção, que hoje usa os settings de desenvolvimento se a variável faltar;
- automatizar smoke tests pós-deploy;
- documentar SLOs, alertas e runbooks do ambiente escolhido;
- testar rotação de chave de criptografia e restauração de backup.

## Prioridade 2 — Evolução do produto

- aplicar o plano contratado em todos os módulos e em todas as formas de cadastrar paciente;
- desligar a rota legada `/api/billing/`;
- enviar pela fila os três e-mails que ainda saem na requisição;
- criar política de versionamento e depreciação da API;
- evoluir telemedicina conforme requisitos técnicos e regulatórios.

## Concluído no código desde a versão anterior

- tenant por organização, com papéis, convites e gestão de equipe;
- sessão em cookies HttpOnly definidos pelo servidor;
- storage privado exigido por padrão nas configurações de produção;
- permissões por papel, com testes por papel e rota;
- quarentena e análise antimalware dos anexos clínicos, com integração ao ClamAV;
- suíte do backend em PostgreSQL na CI;
- verificação automática dos links da documentação (`scripts/validate_docs.py`).

## Regra de atualização

Toda funcionalidade nova deve atualizar, no mesmo Pull Request:

- documentação do módulo;
- caso de uso;
- endpoint e payload, quando aplicável;
- controles e riscos de segurança;
- testes e migrations.

[Voltar](README.md)
