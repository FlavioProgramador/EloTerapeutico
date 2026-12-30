# E2E dos fluxos do produto

Cenários Playwright que passam pelas telas de verdade (frontend de produção + BFF + Django), com dados fictícios. Rodam no workflow `Auth E2E` (`.github/workflows/auth-e2e.yml`), depois dos cenários de login e telemedicina.

## Cenários

| Arquivo | O que comprova |
|---|---|
| `frontend/e2e/flows-agenda.spec.ts` | Nova consulta pelo formulário (paciente, próximo dia útil, primeiro horário livre sugerido), depois confirmar e marcar realizada pelo detalhe da sessão; da sessão realizada, "Gerar documento" abre Documentos com a sessão e o modelo de comparecimento escolhidos. No painel "sessões sem desfecho", marca falta com um clique na sessão passada do seed. |
| `frontend/e2e/flows-financeiro.spec.ts` | Nova receita ligada à paciente, baixa por "Marcar como Pago" com Pix, e o lançamento sai de Pendentes e aparece em Pagos. |
| `frontend/e2e/flows-agendamento-online.spec.ts` | Pessoa nova, sem login, pede um horário em `/agendar/<slug>`; a terapeuta vê o pedido como "Paciente novo" e confirma. |
| `frontend/e2e/flows-documentos.spec.ts` | Emite uma declaração pelo modelo e gera o PDF; envia por e-mail ("Enviado em") e copia o link; a paciente, sem conta, abre o link, baixa o PDF e consegue baixar de novo; a terapeuta vê "Baixado em" e o filtro "Baixados" mostra o documento ("Não enviados" não). |
| `frontend/e2e/flows-prontuario.spec.ts` | Registra uma evolução, encontra na busca depois de recarregar, corrige o texto e confere que a versão anterior foi guardada. A recepção da mesma clínica não abre o prontuário. |
| `frontend/e2e/portal-paciente.spec.ts` | Em tela de celular: o pedido de link responde igual para e-mail cadastrado ou não; o paciente entra pelo link, vê só o que é dele, confirma a sessão, responde um formulário e sai. O link não funciona de novo. |
| `frontend/e2e/portal-marcar.spec.ts` | O paciente, no celular, pede um horário livre; a clínica confirma na agenda e a sessão aparece no portal. |
| `frontend/e2e/portal-tarefas.spec.ts` | O terapeuta envia uma tarefa pelo prontuário; o paciente, no celular, comenta e marca como feita; a resposta volta ao prontuário. |
| `frontend/e2e/assinatura-documento.spec.ts` | O terapeuta pede a assinatura e copia o link; a paciente, no celular, lê o PDF, desenha a assinatura, erra e acerta o código recebido por e-mail e assina; as duas partes veem a versão final. Outra assina só com o teclado, com o nome em letra cursiva. A terapeuta cadastra a própria assinatura, inclui em um documento e remove. Outra pessoa recusa com motivo, e o terapeuta vê. |
| `frontend/e2e/assinatura.spec.ts` | Com o teste gratuito vencido, a área interna fica bloqueada; a pessoa contrata com Pix e só entra depois do aviso de pagamento do Asaas (um aviso sem o segredo é recusado). Agenda o cancelamento e volta atrás. |

## Asaas falso e código por e-mail

As configurações de teste não exigem assinatura, e o cliente do Asaas só aceita os endereços oficiais. Por isso `assinatura.spec.ts` usa um segundo par de servidores: `frontend/e2e/backend_assinatura.py` liga a exigência de assinatura e responde pelo Asaas, sem internet e sem mudar o código do produto. O aviso de pagamento é enviado pelo próprio teste, com o `ASAAS_WEBHOOK_TOKEN` da execução.

O mesmo backend grava os e-mails na pasta `E2E_MAIL_DIR`, de onde `assinatura-documento.spec.ts` lê o código.

## Dados

`frontend/e2e/seed-flows.py` cria a clínica `clinica-e2e-fluxos` já configurada, uma terapeuta, a paciente "Paciente Fictícia E2E" (com e-mail em `example.test`), os modelos ativos "Declaração Fictícia E2E" e "Declaração de Comparecimento E2E" (este com a data da sessão), uma sessão de 29 dias atrás, às 7h, que volta para "agendada" a cada rodada, plano com financeiro e uma grade de agendamento online aberta das 8h às 20h todos os dias (antecedência de 2 horas). Cria também a recepção da clínica, dois pacientes do portal e duas pessoas com o teste vencido: um cenário para a primeira tentativa e outro para a repetição do CI. A semente pode rodar mais de uma vez.

A senha de todos vem de `E2E_FLOWS_PASSWORD`, e o link de entrada do portal é derivado dela. No CI o workflow gera uma senha aleatória a cada execução, junto com as demais credenciais efêmeras; a semente não grava senha em arquivo.

Os cenários fixam o fuso `America/Sao_Paulo` e o idioma `pt-BR`, como os de quem usa o sistema: o runner do CI roda em UTC, e a agenda mostra os horários no fuso da clínica.

Os testes podem rodar de novo no mesmo banco: a agenda usa o primeiro horário livre e filtra pela situação; o financeiro usa descrição única; os documentos usam título único; o agendamento online usa nome, e-mail e celular únicos (a clínica reconhece paciente pelo final do telefone). Portal e assinatura consomem os dados: rode a semente antes de repetir.

## Rodar local

Com um banco descartável, backend e frontend apontando para ele, e a mesma senha nos dois passos:

```bash
export E2E_FLOWS_PASSWORD="$(python -c 'import secrets; print("Aa1!" + secrets.token_urlsafe(24))')"
(cd backend && python manage.py migrate && python manage.py shell < ../frontend/e2e/seed-flows.py)
cd frontend/e2e && E2E_BASE_URL=http://localhost:3000 npm run test:flows
E2E_BASE_URL=http://localhost:3000 npm run test:portal
```

Para a assinatura, suba também o backend falso (na pasta `backend`, `gunicorn --pythonpath ../frontend/e2e backend_assinatura:application --bind 127.0.0.1:8001`) e um frontend com `BACKEND_API_URL` apontando para ele, e rode `npm run test:billing`, com `E2E_MAIL_DIR` apontando para a mesma pasta nos dois.

## Fora do escopo

Pagamento online (Mercado Pago), envio real de e-mail e WhatsApp (o teste de documentos confere que o envio foi aceito e registrado, não a entrega), recorrências e pacotes. Esses fluxos dependem de serviços externos ou já têm testes de backend próprios.

[Voltar](README.md)
