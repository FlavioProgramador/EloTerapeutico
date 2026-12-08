"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { listPlans } from "@/features/billing/api";
import type { Plan } from "@/features/billing/types";
import { cn } from "@/lib/utils";

import { FaqBlock, PageShell } from "../modules/blocks";
import { checkoutHref, currency, FEATURED_PLAN, intervalSuffix, trialHref } from "../plans-data";
import { type Cell, hasYearlyOption, type Interval, orderPlans, recurringPrice, unlocks, visibleGroups } from "./pricing-data";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; plans: Plan[] };

/** Só o que o sistema faz hoje; conferido no backend de assinaturas. */
const FAQ = [
  {
    q: "O que acontece quando o teste de 7 dias acaba?",
    a: "O acesso pausa até você escolher um plano. Nada do que você cadastrou é apagado.",
  },
  {
    q: "Preciso de cartão para começar o teste?",
    a: "Não. O teste começa só com a conta criada; a forma de pagamento entra quando você assina.",
  },
  {
    q: "Como funciona a troca de plano?",
    a: "A troca vale quando o pagamento do novo plano é confirmado; até lá você segue no plano atual. Módulos que o novo plano não inclui ficam bloqueados, sem apagar os dados.",
  },
  {
    q: "E se eu chegar ao limite de pacientes?",
    a: "O cadastro de um novo paciente é recusado até você mudar para um plano com mais vagas. Quem já está cadastrado continua acessível.",
  },
  {
    q: "Posso cancelar quando quiser?",
    a: "Sim, sem multa nem fidelidade. O cancelamento pode ficar para o fim do período já pago, e você usa o sistema até lá.",
  },
];

function CellView({ cell }: { cell: Cell | null }) {
  if (!cell || cell.kind === "no") {
    return (
      <span className="lp-price-no" aria-label="Não incluso">
        —
      </span>
    );
  }
  if (cell.kind === "yes") return <span className="lp-price-yes" role="img" aria-label="Incluso" />;
  return <span>{cell.text}</span>;
}

export function PricingPage() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [interval, setBillingInterval] = useState<Interval>("MONTHLY");

  useEffect(() => {
    let mounted = true;
    listPlans()
      .then((plans) => mounted && setState({ status: "ready", plans }))
      .catch(() => mounted && setState({ status: "error" }));
    return () => {
      mounted = false;
    };
  }, []);

  const plans = useMemo(() => (state.status === "ready" ? orderPlans(state.plans) : []), [state]);
  const groups = useMemo(() => visibleGroups(plans), [plans]);
  const planUnlocks = useMemo(() => unlocks(plans, groups), [plans, groups]);
  const yearly = hasYearlyOption(plans);
  const activeInterval: Interval = yearly ? interval : "MONTHLY";

  return (
    <PageShell>
      <section className="lp-price-hero lp-wrap" aria-labelledby="lp-price-title">
        <div>
          <span className="lp-label">Preços</span>
          <h1 id="lp-price-title">
            Pague pelo que o consultório <span className="lp-serif">usa.</span>
          </h1>
        </div>
        <div>
          <p>
            Todos os planos têm agenda, pacientes e prontuário. O que muda é o que vem junto: financeiro, formulários,
            teleatendimento e a Lia.
          </p>
          <ul className="lp-price-facts">
            <li>7 dias de teste em todos</li>
            <li>Sem fidelidade</li>
            <li>PIX, boleto ou cartão</li>
          </ul>
          {yearly && (
            <div className="lp-price-toggle" role="group" aria-label="Período de cobrança">
              {(["MONTHLY", "YEARLY"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={activeInterval === value} onClick={() => setBillingInterval(value)}>
                  {value === "MONTHLY" ? "Mensal" : "Anual"}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {state.status === "loading" && (
        <div className="lp-plans-grid lp-wrap lp-price-cards" aria-busy="true" aria-label="Carregando planos">
          {[0, 1, 2].map((index) => (
            <div key={index} className="lp-plan-skeleton" />
          ))}
        </div>
      )}

      {(state.status === "error" || (state.status === "ready" && plans.length === 0)) && (
        <div className="lp-wrap lp-price-cards">
          <div className="lp-plan" role="status">
            <b style={{ fontWeight: 500, fontSize: 20 }}>Não foi possível carregar os planos agora.</b>
            <p className="lp-plan-desc">Você pode criar a conta e escolher o plano depois, dentro do sistema.</p>
            <Link className="lp-btn" href="/register" style={{ alignSelf: "start" }}>
              Criar conta <span className="lp-btn-dot" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      {plans.length > 0 && (
        <>
          <div className="lp-plans-grid lp-wrap lp-price-cards">
            {plans.map((plan, index) => {
              const price = recurringPrice(plan, activeInterval) ?? plan.prices.find((item) => item.available)!;
              const featured = plan.slug === FEATURED_PLAN;
              const unlock = planUnlocks[index];
              return (
                <article key={plan.id} className={cn("lp-plan", featured && "is-featured")}>
                  <div className="lp-plan-top">
                    <h2 className="lp-label">{plan.name}</h2>
                    {featured && <span className="lp-plan-badge">Mais escolhido</span>}
                  </div>
                  <div className="lp-plan-price">
                    {currency(price.total_amount, price.currency)}
                    <small> {intervalSuffix(price)}</small>
                  </div>
                  {plan.description && <p className="lp-plan-desc">{plan.description}</p>}
                  <div className="lp-price-unlock">
                    <span>{unlock.base ? `Tudo do ${unlock.base}, e mais` : "O que libera"}</span>
                    <ul>
                      {unlock.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="lp-plan-actions">
                    <Link className="lp-btn" href={trialHref(plan, price)}>
                      Começar teste grátis <span className="lp-btn-dot" aria-hidden="true" />
                    </Link>
                    <Link className="lp-plan-link" href={checkoutHref(plan, price)}>
                      Assinar sem teste
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          <section className="lp-price-compare lp-wrap" aria-labelledby="lp-compare-title">
            <div className="lp-head">
              <div>
                <span className="lp-label">Comparar</span>
                <h2 id="lp-compare-title">
                  Recurso por <span className="lp-serif">recurso.</span>
                </h2>
              </div>
              <p>
                Os valores vêm do mesmo cadastro de planos que o sistema usa para liberar as telas. Toque no nome para ver
                o módulo.
              </p>
            </div>
            <div className="lp-price-table-wrap">
              <table className="lp-price-table">
                <caption className="sr-only">Comparação dos planos por recurso</caption>
                <thead>
                  <tr>
                    <th scope="col">Recurso</th>
                    {plans.map((plan) => (
                      <th key={plan.id} scope="col" className={cn(plan.slug === FEATURED_PLAN && "is-featured")}>
                        {plan.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                {groups.map((group) => (
                  <tbody key={group.name}>
                    <tr className="lp-price-group">
                      <th scope="colgroup" colSpan={plans.length + 1}>
                        {group.name}
                      </th>
                    </tr>
                    {group.rows.map((row) => (
                      <tr key={row.key}>
                        <th scope="row">
                          {row.href ? <Link href={row.href}>{row.name}</Link> : row.name}
                          {row.hint && <small>{row.hint}</small>}
                        </th>
                        {plans.map((plan) => (
                          <td key={plan.id} className={cn(plan.slug === FEATURED_PLAN && "is-featured")}>
                            <CellView cell={row.cell(plan)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
            <p className="lp-plans-note">Preços em reais. A cobrança é feita pelo Asaas, por PIX, boleto ou cartão.</p>
          </section>
        </>
      )}

      <FaqBlock title={["Antes de", "assinar."]} items={FAQ} />
    </PageShell>
  );
}
