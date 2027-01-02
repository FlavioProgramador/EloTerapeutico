# Módulo de documentos

**Status: implementado.**

## Finalidade

Criar modelos reutilizáveis, disponibilizar biblioteca global e gerar documentos associados a pacientes com snapshots e verificação de integridade.

## Entidades

### DocumentTemplate

- UUID público;
- proprietário ou biblioteca global;
- nome, descrição, categoria, tipo e especialidade;
- conteúdo, cabeçalho e rodapé criptografados;
- flags de identificação e assinatura;
- status ativo, inativo ou arquivado;
- versão, uso e auditoria de autoria.

Tipos: declaração, relatório, encaminhamento, atestado, consentimento, recibo e outro.

### GeneratedDocument

Snapshot de template, profissional, paciente, conteúdo renderizado e contexto. Status: rascunho, processando, concluído, falhou, cancelado ou arquivado. Possui número por organização, hash SHA-256, assinatura, idempotência e PDF.

### DocumentSignatureRequest

Pedido de assinatura eletrônica e a prova de quem assinou: quem deveria assinar, prazo, código (só o hash), nome, CPF, IP, navegador, horários, a forma e a imagem da assinatura (`signature_method`, `signature_image`) e a versão assinada do PDF. Nome, CPF, e-mail, imagem e motivo da recusa são criptografados. Há no máximo um pedido ativo por documento.

### ProfessionalSignature

Imagem da assinatura que o profissional cadastrou, uma por pessoa em cada clínica, em campo criptografado. É aparência: não prova quem assinou.

### DocumentSequence

Controla numeração conforme implementação do domínio.

## Regras

- modelo da clínica exige organização e autor; modelo de biblioteca não tem nenhum dos dois;
- nomes de modelos não arquivados são únicos na organização e na biblioteca;
- gestão da biblioteca exige permissão `manage_document_library`;
- documentos gerados preservam snapshots mesmo que o template mude;
- a numeração e a idempotency key são únicas na organização;
- PDFs podem ter hash de integridade;
- arquivamento não remove histórico.

## API

Prefixo `/api/v1/documents/`:

- `templates/`;
- `library/`;
- `generated/`;
- `placeholders/`.

ViewSets expõem actions de geração, importação de biblioteca, download, assinatura ou arquivamento conforme schema OpenAPI.

### Envio ao paciente

Documento concluído (com PDF) pode ir ao paciente por duas actions de `generated/<public_id>/`, ambas com `documents.manage` e o mesmo recorte do download:

- `send-email/` (POST, até 30 por hora por pessoa): cria uma comunicação por e-mail (`document_available`) para o e-mail do cadastro, com link pessoal. Responde 202. Cliques repetidos no mesmo minuto não geram um segundo e-mail. Sem e-mail no cadastro, sem PDF ou com contato bloqueado pelo paciente, responde 409 com a mensagem para a tela;
- `share-link/` (POST): devolve `{url, hours}` para o terapeuta copiar e enviar por outro canal. Resposta sem cache.

Em lote, `generated/send-email-batch/` (POST, `{"public_ids": [...]}`, de 1 a 50, até 20 por hora por pessoa) faz o mesmo `send-email/` para cada documento, cada um ao seu paciente. Um que não dá certo não impede os outros. Responde 200 com `sent` (os enviados) e `skipped` (`public_id`, `title`, `reason`: sem e-mail, sem PDF, contato bloqueado ou "Documento não encontrado." para o que não é da clínica ou do profissional). Cada envio vai para a auditoria.

O link é `/comunicacoes/acao/<token>` (propósito `document_access`): vale 72 horas e baixa o PDF até 10 vezes (o primeiro download marca "Baixado"). Os dois envios ficam na auditoria.

A listagem traz `shared_at` (último link enviado pela clínica, inclusive pela automação `document.available`; o link que o portal cria quando o paciente abre o documento não conta), `link_expired` e `downloaded_at` (quando o paciente baixou, pelo link ou pelo portal). A aba Emitidos mostra isso na coluna "Com o paciente" e oferece o menu de envio.

Filtros da listagem de emitidos: `patient`, `date_from`/`date_to` (data de criação), `status`, `document_type`, `search` e `delivery` — `not_sent` (PDF pronto sem link enviado), `waiting` (enviado, link valendo, sem download), `expired` (enviado, link vencido, sem download) e `downloaded`. A aba Emitidos mostra paciente, situação e período numa linha própria, com "Limpar filtros".

Para quem tem `documents.manage`, a aba Emitidos ainda traz:

- caixas de seleção nos documentos prontos da página (até 50) e a barra "Enviar por e-mail", que usa o envio em lote e avisa, num só aviso, o que foi e o que ficou de fora;
- o aviso "N documentos com link vencido sem download" (filtro `delivery=expired`), com "Ver quais" (aplica o filtro) e "Reenviar a todos" (envio em lote: link novo de 72 horas, e o documento sai do aviso).

### Assinatura eletrônica

Desenho e motivos: [assinatura eletrônica](../../superpowers/specs/2026-12-29-assinatura-eletronica-design.md).

- `request-signature/` (POST, `{"signer": "patient" | "guardian", "send_email": false}`, até 30 por hora por pessoa): abre o pedido, ou renova o que está em aberto, e devolve `{url, expires_at, days, email_sent}`. Responde 409 com a mensagem para a tela se faltar nome ou e-mail no cadastro, se o PDF não estiver pronto ou se o documento já estiver assinado. Paciente menor de idade só pode ser representado pelo responsável legal.
- `cancel-signature/` (POST): encerra o pedido em aberto e invalida os links. Arquivar o documento faz o mesmo.
- A listagem traz `signature` (`status`: `pending`, `expired`, `signed` ou `declined`). O `download/` entrega a versão assinada, quando existe.

O link é `/comunicacoes/acao/<token>` (propósito `document_signature`) e vale 15 dias. Nas rotas públicas desse token:

| Rota | O que faz |
|---|---|
| GET `signature-document/` | Mostra o PDF e registra a primeira abertura. Depois da assinatura, entrega a versão final |
| POST `signature-code/` | Manda um código de 6 dígitos ao e-mail de quem assina: 10 minutos, 5 tentativas, um por minuto, 8 por pedido |
| POST `sign/` | Recebe `{name, cpf, accepted, code, drawing}`. `drawing` é opcional: `{strokes: [[[x, y], ...]], width, height}`; sem ele, a assinatura é o nome em letra cursiva. Erro responde 400 com `message` e `field` |
| POST `decline-signature/` | Recusa, com motivo opcional |

- O código sai direto pelo sistema, fora do histórico de Comunicações: a equipe lê esse histórico e poderia assinar pela pessoa.
- O CPF precisa ser igual ao do cadastro, quando houver.
- O PDF original não muda. A versão final junta o original e a página de comprovante (`pypdf`), que abre com o bloco da assinatura e traz todas as provas abaixo.
- O navegador manda só os pontos do traço (até 200 traços e 4.000 pontos). O servidor confere os números e desenha a imagem. Desenho inválido responde 400 com `field: "signature"` e não gasta tentativa do código.
- `signed_at` só é preenchido quando alguém assina. Antes da migration `0011`, gerar o PDF já preenchia o campo; ela limpa essa marca dos documentos antigos.
- A automação `document.signature_requested` lembra só quem tem pedido em aberto: o paciente ou, quando é ele quem assina, o responsável legal.

É uma assinatura eletrônica simples. O valor jurídico de cada documento deve ser confirmado por advogado.

### Bloco de assinatura e assinatura do profissional

Desenho e motivos: [bloco de assinatura](../../superpowers/specs/2026-12-30-bloco-de-assinatura-design.md).

O bloco (`services/signature_block.py`) mostra a assinatura sobre a linha, o nome, o papel, o registro com a sigla do conselho ("CRP 06/999001"), o número do documento e, se houver assinatura, data e hora no fuso da clínica. Sem assinatura, a linha fica em branco. A imagem vem pronta de `services/signature_ink.py`, então o bloco é igual no WeasyPrint e no gerador simples.

`my-signature/` cuida da assinatura da própria pessoa na clínica ativa, com `documents.view` para ler e `documents.manage` para mudar:

- GET devolve `{has_signature, image, updated_at}`, sem cache; `image` é um data URI;
- PUT recebe o traço em JSON (mesmo formato de `drawing`) ou um arquivo `file` JPG, PNG ou WebP de até 2 MB (30 por hora). A imagem é refeita: ficam só o traço e a transparência, sem fundo nem metadados. Foto sem traço, ou escura demais, é recusada;
- DELETE remove. Documentos já emitidos guardam a própria cópia e não mudam.

`generated/<public_id>/generate/` aceita `{"include_signature": true}`. Só vale para o profissional do documento; para qualquer outra pessoa, ou sem assinatura cadastrada, responde 400. Nunca é presumido: recibos e documentos emitidos sem essa escolha saem com a linha em branco. `can_include_signature`, na listagem, diz se a pessoa pode escolher. Enquanto a tela não sabe se há assinatura cadastrada (carregando ou com erro), ela pergunta antes de gerar, porque o PDF pronto não pode ser refeito.

A letra cursiva é a fonte Caveat, em `apps/documents/assets/fonts`, com a licença SIL OFL 1.1 ao lado.

### Biblioteca

Além das declarações, encaminhamentos e relatório da migration `0002`, a `0009` acrescenta cinco pontos de partida editáveis: "Contrato Terapêutico", "Termo de Consentimento Livre e Esclarecido (TCLE)", "Recibo de Sessão", "Atestado sem Diagnóstico" e "Termo de Autorização para Atendimento de Menor". Trechos entre colchetes são para o profissional preencher. Nenhum pede diagnóstico; o atestado diz isso no texto. O recibo usa a sessão (data, horário, modalidade e valor), então sai pela sessão realizada na agenda.

### Documento da sessão

`GeneratedDocument.appointment` (opcional) liga o documento à sessão da agenda a que ele se refere. Na criação, `appointment_id` precisa ser uma sessão do mesmo paciente e da mesma clínica, já realizada; senão a API responde 400.

Os marcadores `{{sessao.data}}`, `{{sessao.horario}}` (como "14h às 14h50", no fuso da clínica), `{{sessao.modalidade}}` ("presencial", "online", "híbrida") e `{{sessao.valor}}` (valor da sessão, como "R$ 150,00") vêm dessa sessão. Modelo que usa algum deles não sai sem sessão: a API recusa com "Este modelo usa dados da sessão. Emita pela sessão na agenda.", para não emitir documento com data em branco. A lista de modelos traz `uses_session` para a tela saber disso sem baixar o conteúdo.

A "Declaração de Comparecimento" da biblioteca usa a data da sessão (migration `0008`; antes dizia "nesta data" e saía com a data da emissão). Cópias que as clínicas já fizeram não mudam.

Na agenda, o detalhe de uma sessão realizada mostra "Gerar documento" para quem tem `documents.manage` e `documents.view_issued`. O botão abre `/dashboard/documentos?tab=generated&patient=<id>&sessao=<id>`: o modal vem com paciente fixo, a sessão descrita e o primeiro modelo ativo que usa a sessão. Fora da agenda, esses modelos aparecem desabilitados no modal.

### Layout do PDF

O texto do modelo é um markdown simples (`#`, `##`, `-`, `**negrito**`, `*itálico*`). Uma linha em branco separa parágrafos; duas seguidas abrem um espaço. Modelos salvos com HTML simples (`<p>`, `<br>`, `<strong>`, `<em>`, `<h1>`–`<h3>`, listas) são convertidos para esse markdown antes dos marcadores, então as tags não aparecem no documento. Outras tags são removidas, e o resultado continua escapado: valor de paciente nunca vira HTML. Documentos já emitidos guardam o texto da época; para corrigir um antigo, emita de novo.

Sem identidade visual configurada, o layout padrão traz:

- o nome da clínica, com endereço e telefone, se o modelo identifica a clínica;
- o título (`# ...`) centralizado;
- o texto justificado;
- o bloco de assinatura do profissional;
- no rodapé, o número do documento e "página X de Y".

O mesmo HTML funciona no gerador simples usado sem WeasyPrint (desenvolvimento no Windows), que entende só `align`, `<font>`, `<hr>` e a imagem da assinatura.

## Frontend

Rota `/dashboard/documentos` e feature associada oferecem biblioteca, modelos e documentos gerados.

## Segurança

- conteúdos e snapshots textuais usam criptografia de campo;
- downloads validam a organização, o papel e o vínculo com o paciente;
- placeholders não podem permitir execução de código;
- HTML/PDF deve ser sanitizado;
- storage deve ser privado;
- hashes detectam alteração, mas não substituem assinatura digital qualificada.

## Testes e limitações

Existem testes no domínio de documentos e segurança clínica. Assinatura por hash não deve ser divulgada como certificado ICP-Brasil sem implementação específica. A configuração da identidade da clínica é operacional.

[Voltar aos módulos](../README.md)
