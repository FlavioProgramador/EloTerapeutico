# E2E de agenda, financeiro, agendamento online e documentos

Cenários Playwright que passam pelas telas de verdade (frontend de produção + BFF + Django), com dados fictícios. Rodam no workflow `Auth E2E` (`.github/workflows/auth-e2e.yml`), depois dos cenários de login e telemedicina.

## Cenários

| Arquivo | O que comprova |
|---|---|
| `frontend/e2e/flows-agenda.spec.ts` | Nova consulta pelo formulário (paciente, próximo dia útil, primeiro horário livre sugerido), depois confirmar e marcar realizada pelo detalhe da sessão; da sessão realizada, "Gerar declaração" abre Documentos com a sessão e o modelo de comparecimento escolhidos. No painel "sessões sem desfecho", marca falta com um clique na sessão passada do seed. |
| `frontend/e2e/flows-financeiro.spec.ts` | Nova receita ligada à paciente, baixa por "Marcar como Pago" com Pix, e o lançamento sai de Pendentes e aparece em Pagos. |
| `frontend/e2e/flows-agendamento-online.spec.ts` | Pessoa nova, sem login, pede um horário em `/agendar/<slug>`; a terapeuta vê o pedido como "Paciente novo" e confirma. |
| `frontend/e2e/flows-documentos.spec.ts` | Emite uma declaração pelo modelo e gera o PDF; envia por e-mail ("Enviado em") e copia o link; a paciente, sem conta, abre o link, baixa o PDF e consegue baixar de novo; a terapeuta vê "Baixado em" e o filtro "Baixados" mostra o documento ("Não enviados" não). |

## Dados

`frontend/e2e/seed-flows.py` cria a clínica `clinica-e2e-fluxos` já configurada, uma terapeuta, a paciente "Paciente Fictícia E2E" (com e-mail em `example.test`), os modelos ativos "Declaração Fictícia E2E" e "Declaração de Comparecimento E2E" (este com a data da sessão), uma sessão de 29 dias atrás, às 7h, que volta para "agendada" a cada rodada, plano com financeiro e uma grade de agendamento online aberta das 8h às 20h todos os dias (antecedência de 2 horas). A semente pode rodar mais de uma vez.

A senha da terapeuta vem de `E2E_FLOWS_PASSWORD`. No CI o workflow gera uma senha aleatória a cada execução, junto com as demais credenciais efêmeras; a semente não grava senha em arquivo.

Os cenários fixam o fuso `America/Sao_Paulo` e o idioma `pt-BR`, como os de quem usa o sistema: o runner do CI roda em UTC, e a agenda mostra os horários no fuso da clínica.

Os testes podem rodar de novo no mesmo banco: a agenda usa o primeiro horário livre e filtra pela situação; o financeiro usa descrição única; os documentos usam título único; o agendamento online usa nome, e-mail e celular únicos (a clínica reconhece paciente pelo final do telefone).

## Rodar local

Com um banco descartável, backend e frontend apontando para ele, e a mesma senha nos dois passos:

```bash
export E2E_FLOWS_PASSWORD="$(python -c 'import secrets; print("Aa1!" + secrets.token_urlsafe(24))')"
(cd backend && python manage.py migrate && python manage.py shell < ../frontend/e2e/seed-flows.py)
cd frontend/e2e && E2E_BASE_URL=http://localhost:3000 npm run test:flows
```

## Fora do escopo

Pagamento online (Mercado Pago), envio real de e-mail e WhatsApp (o teste de documentos confere que o envio foi aceito e registrado, não a entrega), recorrências e pacotes. Esses fluxos dependem de serviços externos ou já têm testes de backend próprios.

[Voltar](README.md)
