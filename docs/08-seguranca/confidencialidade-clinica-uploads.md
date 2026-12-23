# Confidencialidade clínica e uploads

## Conteúdo clínico

`EncryptedTextField` cifra texto com Fernet após derivar uma chave SHA-256 da variável configurada. Valores persistidos recebem versão `v1:` ou `v2:`. Falha de descriptografia retorna marcador de dado inacessível.

### Escopo

A criptografia é aplicada a campos selecionados, como conteúdo de evolução, aditivos e snapshots documentais. Ela não equivale a criptografia automática de todas as colunas, banco, backups ou logs.

### Confidencialidade

- evolução comum: visível conforme acesso ao prontuário;
- evolução confidencial: autor ou permissão explícita;
- exportação confidencial: permissão específica;
- admins não devem receber acesso clínico apenas por papel global;
- worker filtra evoluções conforme permissão do solicitante.

## Sanitização de conteúdo

- normalização Unicode NFC;
- remoção de controles;
- remoção de tags HTML;
- remoção de esquemas `javascript`, `vbscript` e `data`;
- remoção de handlers `on*`;
- limite configurável de tamanho;
- renderização segura posterior para PDF.

## Uploads clínicos

### Implementado

- tamanho maior que zero;
- máximo padrão de 10 MB;
- até dez anexos por evolução por padrão;
- extensões JPEG/JPG, PNG, GIF, WebP e PDF;
- MIME declarado coerente;
- magic bytes coerentes;
- nome de exibição sanitizado;
- paths controlados e storage abstrato.

### Pendente

- antivírus/antimalware;
- quarentena e análise assíncrona;
- Content Disarm and Reconstruction para PDFs, quando exigido;
- limites no proxy e storage;
- classificação e retenção por tipo;
- validação de imagens além do cabeçalho.

## Rotação de chave

Ensaie em staging antes. Todos os processos (API, workers e Beat) precisam da mesma configuração.

1. faça backup do banco e guarde a chave atual;
2. confira o estado com `python manage.py reencrypt_fields --dry-run`: não pode haver valor ilegível;
3. defina `FIELD_ENCRYPTION_KEY_V2` com a chave nova em todos os processos e reinicie-os. A partir daí o sistema grava com a nova e lê com as duas;
4. rode `python manage.py reencrypt_fields`. Pode ser repetido: o que já está na chave nova é ignorado;
5. rode de novo com `--dry-run` e confirme `0 valores a regravar`;
6. passe a chave nova para `FIELD_ENCRYPTION_KEY`, remova `FIELD_ENCRYPTION_KEY_V2` e reinicie todos os processos;
7. guarde a chave antiga enquanto existir backup feito com ela: sem ela, esse backup não pode ser lido.

O comando trava cada lote enquanto grava, não altera `updated_at` e termina com erro se encontrar valor ilegível, listando modelo, campo e id.

## Dado ilegível

Quando nenhuma chave configurada abre um valor, a leitura mostra `[DADO INACESSÍVEL]` e:

- salvar o registro por outro motivo devolve ao banco o texto cifrado original, sem alteração;
- enviar o próprio aviso como texto é recusado com `409` e código `UNREADABLE_DATA`;
- um log `CRITICAL` `encrypted_field_unreadable` é emitido no máximo uma vez por hora em cada processo, com o nome do campo e sem conteúdo. Com `SENTRY_DSN`, vira evento no Sentry.

Verifique primeiro se a chave do ambiente é a correta. Versões anteriores podiam gravar o aviso no lugar do texto; `reencrypt_fields --dry-run` lista esses casos como "Já perdido", e só um backup recupera o original.

Limites: apagar o aviso e escrever um texto novo substitui o original, e o sistema não impede a inicialização com uma chave errada. Nesse caso, os registros novos são gravados com ela, então corrija a chave assim que o alerta aparecer e guarde a errada até regravar esses registros.

[Voltar](README.md)
