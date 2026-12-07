# E2E de agenda, financeiro e agendamento online

Cenários Playwright que passam pelas telas de verdade (frontend de produção + BFF + Django), com dados fictícios. Rodam no workflow `Auth E2E` (`.github/workflows/auth-e2e.yml`), depois dos cenários de login e telemedicina.

## Cenários

| Arquivo | O que comprova |
|---|---|
| `frontend/e2e/flows-agenda.spec.ts` | Nova consulta pelo formulário (paciente, data, primeiro horário livre sugerido), depois confirmar e marcar realizada pelo detalhe da sessão. |
| `frontend/e2e/flows-financeiro.spec.ts` | Nova receita ligada à paciente, baixa por "Marcar como Pago" com Pix, e o lançamento sai de Pendentes e aparece em Pagos. |
| `frontend/e2e/flows-agendamento-online.spec.ts` | Pessoa nova, sem login, pede um horário em `/agendar/<slug>`; a terapeuta vê o pedido como "Paciente novo" e confirma. |

## Dados

`frontend/e2e/seed-flows.py` cria a clínica `clinica-e2e-fluxos` já configurada, uma terapeuta com senha aleatória, a paciente "Paciente Fictícia E2E", plano com financeiro e uma grade de agendamento online aberta das 8h às 20h todos os dias (antecedência de 2 horas). A semente pode rodar mais de uma vez.

E-mail, senha e slug vão para `$GITHUB_ENV` no CI, ou para `frontend/e2e/.e2e-flows.env` (ignorado pelo Git) quando roda local.

Os testes podem rodar de novo no mesmo banco: a agenda usa o primeiro horário livre e filtra pela situação; o financeiro usa descrição única; o agendamento online usa nome, e-mail e celular únicos (a clínica reconhece paciente pelo final do telefone).

## Rodar local

Com um banco descartável, backend e frontend apontando para ele:

```powershell
cd backend; python manage.py migrate; python manage.py shell -c "exec(open('../frontend/e2e/seed-flows.py', encoding='utf-8').read())"
```

```bash
cd frontend/e2e
set -a; . ./.e2e-flows.env; set +a
E2E_BASE_URL=http://localhost:3000 npm run test:flows
```

## Fora do escopo

Pagamento online (Mercado Pago), envio real de e-mail e WhatsApp, recorrências e pacotes. Esses fluxos dependem de serviços externos ou já têm testes de backend próprios.

[Voltar](README.md)
