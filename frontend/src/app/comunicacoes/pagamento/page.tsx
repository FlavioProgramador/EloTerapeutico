"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";

import { takePaymentPath } from "@/features/communications/public/payment-return";

/** Volta do Mercado Pago. Não lê nem mostra os parâmetros da URL: quem confirma é o servidor. */
export default function PaymentReturnPage() {
  const router = useRouter();
  const [lost, setLost] = useState(false);
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const path = takePaymentPath(() => window.sessionStorage);
    if (path) router.replace(path);
    // O armazenamento só existe no navegador.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else setLost(true);
  }, [router]);

  return (
    <main className="grid min-h-screen place-items-center bg-background p-4">
      <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-7 text-center shadow-xl sm:p-10" aria-live="polite">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
          <CreditCard className="h-7 w-7" aria-hidden="true" />
        </span>
        {lost ? (
          <>
            <h1 className="mt-5 text-2xl font-bold">Você voltou do Mercado Pago</h1>
            <p className="mt-3 text-sm text-muted-foreground">
              Se você concluiu o pagamento, a clínica recebe a confirmação automaticamente. Não precisa pagar de novo.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Para ver a situação ou tentar outra vez, abra de novo o link que a clínica enviou.
            </p>
          </>
        ) : (
          <>
            <h1 className="sr-only">Voltando do pagamento</h1>
            <p className="mt-6 inline-flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Conferindo o pagamento...
            </p>
          </>
        )}
      </section>
    </main>
  );
}
