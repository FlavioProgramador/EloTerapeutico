"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { listPlans } from "@/features/billing/api";
import type { Plan } from "@/features/billing/types";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import {
  checkoutHref,
  currency,
  FEATURED_PLAN,
  intervalSuffix,
  PLAN_ORDER,
  planFeatures,
  preferredPrice,
  trialHref,
} from "../plans-data";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; plans: Plan[] };

/** Planos reais de `billing/plans/`; o backend é a fonte de preço, limites e recursos. */
export function Plans() {
  const root = useRef<HTMLElement>(null);
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let mounted = true;
    listPlans()
      .then((plans) => mounted && setState({ status: "ready", plans }))
      .catch(() => mounted && setState({ status: "error" }));
    return () => {
      mounted = false;
    };
  }, []);

  const plans = useMemo(() => {
    if (state.status !== "ready") return [];
    return [...state.plans]
      .filter((plan) => preferredPrice(plan))
      .sort((a, b) => PLAN_ORDER.indexOf(a.slug) - PLAN_ORDER.indexOf(b.slug));
  }, [state]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(".lp-head", {
          y: 50,
          autoAlpha: 0,
          duration: 1.1,
          ease: "expo.out",
          scrollTrigger: { trigger: ".lp-head", start: "top 85%" },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section ref={root} className="lp-plans lp-wrap" id="planos" aria-labelledby="lp-plans-title">
      <div className="lp-head">
        <div>
          <span className="lp-label">Planos</span>
          <h2 id="lp-plans-title">
            Do tamanho do seu <span className="lp-serif">consultório.</span>
          </h2>
        </div>
        <p>Todos começam com 7 dias de teste. Troque de plano ou cancele quando precisar.</p>
      </div>

      {state.status === "loading" && (
        <div className="lp-plans-grid" aria-busy="true" aria-label="Carregando planos">
          {[0, 1, 2].map((index) => (
            <div key={index} className="lp-plan-skeleton" />
          ))}
        </div>
      )}

      {(state.status === "error" || (state.status === "ready" && plans.length === 0)) && (
        <div className="lp-plan" role="status">
          <b style={{ fontWeight: 500, fontSize: 20 }}>Não foi possível carregar os planos agora.</b>
          <p className="lp-plan-desc">
            Você pode criar a conta e escolher o plano depois, dentro do sistema.
          </p>
          <Link className="lp-btn" href="/register" style={{ alignSelf: "start" }}>
            Criar conta <span className="lp-btn-dot" aria-hidden="true" />
          </Link>
        </div>
      )}

      {state.status === "ready" && plans.length > 0 && (
        <>
          <div className="lp-plans-grid">
            {plans.map((plan) => {
              const price = preferredPrice(plan)!;
              const featured = plan.slug === FEATURED_PLAN;
              return (
                <article key={plan.id} className={cn("lp-plan", featured && "is-featured")}>
                  <div className="lp-plan-top">
                    <span className="lp-label">{plan.name}</span>
                    {featured && <span className="lp-plan-badge">Mais escolhido</span>}
                  </div>
                  <div className="lp-plan-price">
                    {currency(price.total_amount, price.currency)}
                    <small> {intervalSuffix(price)}</small>
                  </div>
                  {plan.description && <p className="lp-plan-desc">{plan.description}</p>}
                  <ul>
                    {planFeatures(plan).map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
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
          <p className="lp-plans-note">
            Preços em reais. A cobrança é feita pelo Asaas, por PIX, boleto ou cartão.{" "}
            <Link href="/precos" className="lp-plans-compare">
              Comparar recurso por recurso
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
