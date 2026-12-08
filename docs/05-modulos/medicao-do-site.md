# Medição do site

**Status: implementado.**

## Finalidade

Saber quantas visitas as páginas públicas recebem, de onde vêm e quantas viram
clique em "começar teste", "assinar sem teste" ou conta criada, sem cookies e sem
serviços de terceiros.

## O que é guardado

`apps.analytics.SiteMetric` tem um contador por **dia, página, evento, origem e
tipo de aparelho**. Cada evento só soma 1 na linha da combinação.

- **Não** guarda IP, navegador, cookie, sessão, usuário nem identificador de
  visitante. Por isso não existe "visitante único"; as taxas são razões entre
  contagens.
- **Páginas aceitas:** `/`, `/modulos`, `/modulos/<módulo>`, `/recursos`,
  `/para-pacientes`, `/seguranca`, `/precos` e `/register`. Qualquer outra (portal,
  links com token, agendamento por clínica, telas internas) é descartada no backend.
- **Eventos:** `view`, `cta_trial`, `cta_checkout`, `signup`.
- **Origem:** `utm_source` da página quando existe; senão o domínio do site anterior
  (o navegador envia só o domínio, nunca o caminho); `interno` para navegação
  dentro do site; `direto` sem origem.
- **Aparelho:** `celular` (largura até 767 px) ou `computador`.

## Como chega

- `SiteMetrics` (frontend, `features/landing/components/site-metrics.tsx`) fica nas
  páginas da landing: conta a visita e os cliques em links para `/register`
  (`mode=paid` conta como assinatura). O cadastro concluído envia `signup`.
- Envio por `navigator.sendBeacon` para `/api/backend/public/metrics/event/`, rota
  pública do BFF (só confere a origem). Navegadores com *Global Privacy Control* ou
  *Do Not Track* não enviam nada.
- `POST /api/v1/public/metrics/event/` responde sempre 204. Robôs (pelo
  `User-Agent`, que não é gravado), corpo acima de 2 KB, evento ou página fora da
  lista são ignorados. Limite de 120 pedidos por minuto por IP; o IP só passa pelo
  limite e não é gravado.

## Onde ver

Admin interno → **Medição do site**: resumo dos últimos 30 dias (visitas, cliques,
contas criadas, taxas, páginas, origens e aparelhos) acima da lista por dia. A
lista é só leitura; apagar linhas fica restrito a superusuário.

## Limites conhecidos

- Sem identificação de visitante, quem recarrega a página conta de novo.
- Bloqueadores de conteúdo podem impedir o envio; os números são um piso.
- A política de privacidade descreve a medição na seção "Medição das páginas
  públicas".
