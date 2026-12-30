# Direitos do titular

A organização deve criar processo para receber, validar identidade, analisar e responder solicitações. O software oferece partes técnicas, não um portal completo de direitos.

## Autoatendimento do profissional

Em Configurações › Segurança e sessões, quem usa o sistema pode:

- **baixar os dados da conta** (`GET /api/v1/auth/me/export/`): perfil, consentimentos, acessos, logins conectados, vínculos com organizações, assinaturas do plano e a imagem da assinatura usada em documentos, em JSON. Prontuários e cadastros de pacientes não entram, porque pertencem ao consultório (controlador). A exportação gera evento `EXPORT` na auditoria;
- **pedir a exclusão da conta** (`POST /api/v1/auth/me/deletion-request/`): abre um pedido (`AccountDeletionRequest`) e avisa `PRIVACY_CONTACT_EMAIL` sem dados pessoais no e-mail. Nada é apagado na hora: o encarregado confere pacientes a transferir e prontuários sob guarda e conclui pelo Django Admin. O titular pode cancelar enquanto o pedido está pendente.

## Acesso e confirmação

Usar consultas e exportações autorizadas. Antes de entregar, revisar dados de terceiros, conteúdo confidencial, metadados e formato seguro.

## Correção

Dados administrativos podem ser atualizados. Registros clínicos bloqueados não devem ser sobrescritos; use aditivo/retificação para preservar integridade.

## Portabilidade/exportação

Existem CSV, relatórios e PDFs. Formato, escopo e interoperabilidade precisam ser definidos por processo. Links devem expirar e a entrega deve ser autenticada.

## Anonimização, bloqueio e eliminação

Há ação de auditoria `ANONYMIZE`, mas não foi comprovado workflow completo para todos os domínios. Avaliar obrigação de retenção antes de eliminar.

## Revogação de consentimento

O modelo de paciente registra consentimento administrativo, mas isso não constitui gestão completa de consentimentos. Revogação não elimina automaticamente outras bases legais ou obrigações.

## Procedimento mínimo

1. registrar solicitação sem dados excessivos;
2. autenticar titular/representante;
3. identificar controlador e sistemas;
4. avaliar base e exceções;
5. executar ação aprovada;
6. revisar resultado;
7. entregar por canal seguro;
8. registrar evidência e prazo.

[Voltar](README.md)
