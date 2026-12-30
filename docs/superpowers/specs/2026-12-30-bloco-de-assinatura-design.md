# Bloco de assinatura dos documentos: desenho

Aprovado em 30/12/2026. Complementa a [assinatura eletrônica](2026-12-29-assinatura-eletronica-design.md). Uso e contratos: [módulo de documentos](../../05-modulos/documentos/README.md).

## Objetivo

O PDF mostra uma assinatura com aparência de assinatura: traço sobre a linha, nome, papel, registro com o conselho, data, hora e código. O traço é aparência; a prova continua sendo o registro da assinatura eletrônica.

## Abordagens

| Assinatura do paciente | A favor | Contra |
|---|---|---|
| **Na página final, junto das provas (escolhida)** | O original não muda e o SHA-256 continua valendo; funciona com documentos já emitidos | Não fica dentro do contrato |
| Carimbada sobre a linha do contrato | Parece mais com papel | Pode cair no lugar errado em modelos editados |

## Regras

- **Paciente ou responsável** escolhe entre desenhar (dedo, mouse ou caneta) e usar o nome digitado em letra cursiva, que funciona só com o teclado. A forma escolhida aparece no comprovante.
- O navegador manda só os pontos do traço. A imagem é desenhada no servidor, a partir de números conferidos. Página antiga, que não manda a forma, assina com o nome em letra cursiva.
- **Profissional** cadastra a assinatura uma vez em Configurações > Perfil, desenhando ou enviando JPG, PNG ou WebP de até 2 MB. Vale só na clínica em que foi cadastrada. A imagem enviada é refeita: sobra o traço, sem fundo nem metadados.
- Ela só entra no PDF quando a própria pessoa, que é a profissional do documento, marca "Incluir minha assinatura" ao gerar. Sem isso, a linha fica em branco, inclusive em recibos e quando outra pessoa emite.
- O documento guarda uma cópia. Trocar ou remover a assinatura não muda o que já foi emitido.
- Imagens ficam em campos criptografados, fora de logs, da auditoria e do Django Admin.
- O mesmo bloco sai no WeasyPrint (produção) e no gerador simples (desenvolvimento no Windows).

## Fora do escopo

Certificado ICP-Brasil, assinatura automática em recibos, várias pessoas no mesmo documento e carimbo dentro do contrato.
