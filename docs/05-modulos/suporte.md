# Suporte

Página própria `/suporte`, fora do painel, com Ajuda, Novidades e Ideias. Exige login. Não é um item do menu: abre em outra aba pelo ícone de interrogação, no topo (ou no rodapé do menu, no celular). Backend em `apps/support`.

## Ajuda e novidades

- O texto fica em `apps/support/content.py` e é a fonte única: a Lia responde com os mesmos artigos (`assistant.services.help`). Mudou uma tela, ajuste o artigo.
- Um artigo tem texto, passos opcionais e o endereço da tela. Um teste confere que o endereço existe.
- A busca da página roda no navegador: o que a pessoa digita não vai para o servidor.
- Uma entrega nova entra no começo de `NEWS`, com a data da publicação.
- Contato: `SUPPORT_EMAIL` e, se preenchido, `SUPPORT_WHATSAPP`.

## Ideias

- Toda ideia nasce em revisão e só aparece depois de publicada no Django Admin (Suporte › Ideias). Revise o texto antes: ele fica visível para todas as clínicas.
- A API não devolve autor nem clínica. O autor fica só para a moderação e para a pessoa ver e retirar o que enviou; a clínica não é gravada.
- CPF, telefone e e-mail são recusados no título e no texto. Nomes não são detectáveis: a revisão é quem barra.
- Um voto por pessoa, garantido no banco. Quem envia já vota. Ideia entregue ou que não seguirá não recebe votos.
- Até 5 ideias em revisão por pessoa.
- A resposta do Elo, quando preenchida, é pública.

| Rota | Uso |
|---|---|
| `GET /api/v1/support/help/` | temas, artigos e contato |
| `GET /api/v1/support/news/` | novidades |
| `GET/POST /api/v1/support/ideas/` | lista (`status`, `order`, `search`, `page`) e envio |
| `DELETE /api/v1/support/ideas/{id}/` | a pessoa retira a própria ideia não publicada |
| `POST/DELETE /api/v1/support/ideas/{id}/vote/` | vota ou retira o voto |

Testes: `apps/support/tests/test_support.py` e `frontend/support.test.mjs`.

[Voltar aos módulos](README.md)
