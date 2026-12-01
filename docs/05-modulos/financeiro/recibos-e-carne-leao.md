# Recibos e Carnê-Leão (Receita Saúde)

## Recibo em PDF

No menu de uma receita paga com paciente, **"Recibo (PDF)"** gera o recibo e baixa o arquivo.

- **Emitente:** o profissional da cobrança, com nome, CPF (Configurações → Receita Saúde) e registro profissional.
- **Pagador:** o responsável financeiro, se cadastrado; se não, o responsável legal; se não, o próprio paciente. O paciente é sempre o beneficiário e aparece no texto quando é outra pessoa que paga.
- **Conteúdo:** valor recebido com extenso (`amount_in_words`), data do pagamento, referência ao serviço e número.
- **Documento:** o recibo é um documento do módulo de documentos (`document_type = receipt`), com a numeração sequencial da organização (`DOC-AAAA-NNNNNN`) e o PDF guardado no armazenamento privado. Pode ser enviado ao paciente pelos links de documento e aparece no portal quando enviado.
- **Um recibo por cobrança** (`idempotency_key = receipt:<id>`). Baixar de novo devolve o mesmo número.
- **Requisitos:** receita paga ou parcialmente paga, com paciente. Emitir exige `finances.manage` e fica no log de auditoria.

## Arquivo do Carnê-Leão

Em Financeiro → A receber, o botão **"Carnê-Leão"** gera o arquivo do mês para **Escrituração → Importar Escrituração** no Carnê-Leão Web. Na importação, a Receita **lança o rendimento e emite o recibo do Receita Saúde** de cada linha. Esse recibo é obrigatório para profissionais de saúde pessoa física desde 2025.

### Leiaute

O leiaute foi conferido no modelo oficial da Receita, o arquivo "Modelo de arquivo para recibos do Receita Saúde.csv" do pacote `escrituracao-carne-leao.zip`:

- sem cabeçalho, campos separados por `;`, codificação Windows-1252, quebra de linha CRLF, até 1.000 linhas;
- 16 campos por linha:

```
data;R01.001.001;ocupação;valor;;descrição;PF;CPF pagador;CPF beneficiário;;;;;S;CPF profissional;registro
```

| Campo | Origem |
|---|---|
| data | dia em que o pagamento foi recebido (`paid_at`) |
| ocupação | escolhida na tela: 255 Psicólogo (padrão), 225, 226, 230, 231, 232 |
| valor | valor recebido, com vírgula e sem separador de milhar |
| descrição | o serviço (ex.: "Sessão de 12/11/2026"), sem o nome do paciente |
| CPF pagador / beneficiário | como no recibo em PDF, só dígitos e com dígitos verificadores válidos |
| CPF profissional | CPF da prática de quem exporta; precisa ser o do login no Carnê-Leão |
| registro | registro profissional do usuário (até 15 caracteres) |

### Regras

- O arquivo é sempre **do próprio profissional** que exporta, porque o CPF dele precisa bater com o login na Receita.
- A tela mostra o total do mês, o que bloqueia o envio (CPF profissional ausente ou inválido, ocupação fora da lista) e cada pagamento que fica de fora (CPF de quem pagou ou do paciente ausente ou inválido).
- A importação da Receita soma aos lançamentos que já existem: importar o mesmo mês duas vezes duplica.
- A ocupação fica salva por profissional em Configurações → Receita Saúde, onde também dá para desligar o recurso.
- Cobrança com nota fiscal não entra no arquivo. Depois de importar, **"Já importei"** registra o recibo (`FiscalDocument`) das cobranças do arquivo baixado, que deixam de entrar nos próximos. Se o valor mudar depois, a cobrança fica de fora com aviso.
- Psicanalista (ocupação 254) não consta entre as ocupações aceitas no Receita Saúde.

| Rota | Uso |
|---|---|
| `POST /api/v1/finances/<id>/receipt/` | PDF do recibo |
| `GET /api/v1/finances/carne-leao/?month=AAAA-MM&occupation=255` | Prévia do mês |
| `GET /api/v1/finances/carne-leao/file/?month=AAAA-MM&occupation=255` | Arquivo para importação |
| `POST /api/v1/finances/carne-leao/confirm/` | Registra os recibos importados (`month`, `transactions`) |
| `GET/PATCH /api/v1/finances/receita-saude/` | Uso, ocupação e pacientes sem CPF |

Fontes: [Manual do Carnê-Leão](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/pagamento/carne-leao/manual) (formato do arquivo e tabela de ocupações).
