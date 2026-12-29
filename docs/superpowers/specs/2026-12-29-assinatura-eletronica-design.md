# Assinatura eletrônica de documentos: desenho

Aprovado em 29/12/2026. Implementação: [módulo de documentos](../../05-modulos/documentos/README.md).

## Objetivo

O paciente, ou o responsável legal, assina contratos e termos pela internet, com prova guardada de quem assinou, quando e qual arquivo.

## Problema que motivou

Gerar o PDF já gravava `signed_at`, sem ninguém assinar. Por isso o lembrete automático de assinatura pendente nunca saía.

## Abordagens

| Abordagem | A favor | Contra |
|---|---|---|
| **Dentro do Elo (escolhida)** | Sem custo por documento; nenhum dado sai para terceiros | A prova é o registro do próprio Elo; assinatura eletrônica simples |
| Empresa especializada | Prova de terceiro; aceita certificado digital | Custo, contrato e envio do documento para fora |

## Como funciona

1. Em Documentos, o terapeuta escolhe **Pedir assinatura**, de quem (paciente ou responsável) e envia por e-mail ou copia o link. Menor de idade: só o responsável assina.
2. A pessoa abre o documento, informa nome completo e CPF, marca que leu e concorda e confirma com um código de 6 dígitos enviado ao e-mail do cadastro.
3. O PDF original não muda. Uma versão final junta o original e uma página de comprovante.
4. A pessoa pode recusar, com motivo opcional. O terapeuta pode cancelar o pedido enquanto não houver assinatura.
5. Pedido pendente aparece no portal do paciente, e o documento assinado pode ser baixado pelos dois lados.

## Regras

- Um pedido ativo por documento. Vale 15 dias. Documento assinado não aceita outro pedido.
- O código vai só para o e-mail de quem assina e **não** passa pelo histórico de Comunicações, que a equipe lê. Vale 10 minutos, 5 tentativas, um por minuto e no máximo 8 por pedido. No banco fica só o hash.
- Assinar exige ter aberto o documento pelo link. O CPF precisa ser válido e, se houver CPF no cadastro, igual a ele.
- Na hora de assinar, o hash do arquivo é conferido com o do pedido.
- Nome, CPF, e-mail e motivo da recusa ficam criptografados. O comprovante mostra CPF e e-mail parciais.

## Fora do escopo

Certificado ICP-Brasil, várias pessoas no mesmo documento, assinatura por WhatsApp, assinatura do profissional e página pública de conferência.

## Riscos

- O valor jurídico de cada documento deve ser confirmado por advogado.
- Quem controla a caixa de e-mail do cadastro consegue assinar.
