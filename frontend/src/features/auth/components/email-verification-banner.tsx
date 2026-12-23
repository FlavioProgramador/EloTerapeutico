"use client";

import { MailCheck } from "lucide-react";
import { useEffect } from "react";

import { useAuth, type User } from "@/contexts/auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

import { useResendConfirmation } from "../use-resend-confirmation";

function ResendButton({ className }: { className?: string }) {
  const resend = useResendConfirmation();
  return (
    <button
      type="button"
      onClick={() => resend.mutate()}
      disabled={resend.isPending || resend.isSuccess}
      className={cn(
        "shrink-0 rounded-full border border-info/30 px-3 py-1 text-[13px] font-medium hover:bg-info/10 disabled:opacity-60",
        className,
      )}
    >
      {resend.isSuccess ? "Link reenviado" : "Reenviar link"}
    </button>
  );
}

/** Lembra quem se cadastrou com senha de confirmar o e-mail, com reenvio do link. */
export function EmailVerificationBanner() {
  const { user, updateUser } = useAuth();
  const pending = Boolean(user && user.email_verified === false);

  // O link costuma abrir em outra aba: ao voltar para esta, confere se já valeu.
  useEffect(() => {
    if (!pending) return;
    let mounted = true;
    const check = () => {
      api
        .get<User>("auth/me/")
        .then(({ data }) => {
          if (mounted && data.email_verified) updateUser({ email_verified: true });
        })
        .catch(() => undefined);
    };
    window.addEventListener("focus", check);
    return () => {
      mounted = false;
      window.removeEventListener("focus", check);
    };
  }, [pending, updateUser]);

  if (!user || !pending) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-info-soft px-4 py-2.5 text-[13.5px] text-info md:px-7"
    >
      <MailCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        Confirme seu e-mail pelo link que enviamos para <b className="font-medium">{user.email}</b>. Até lá, convites e
        mensagens a pacientes ficam bloqueados.
      </span>
      <ResendButton />
    </div>
  );
}

/** O mesmo aviso, ao lado da ação que depende da confirmação. */
export function EmailVerificationNotice({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (!user || user.email_verified !== false) return null;
  return (
    <div role="note" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-info/25 bg-info-soft px-4 py-3 text-sm text-info">
      <MailCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      <ResendButton />
    </div>
  );
}
