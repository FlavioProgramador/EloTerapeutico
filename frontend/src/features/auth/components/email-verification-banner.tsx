"use client";

import { useMutation } from "@tanstack/react-query";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/contexts/auth";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

/** Lembra quem se cadastrou com senha de confirmar o e-mail, com reenvio do link. */
export function EmailVerificationBanner() {
  const { user } = useAuth();
  const resend = useMutation({
    mutationFn: () => api.post<{ sent?: boolean; confirmed?: boolean }>("auth/email/resend/").then((response) => response.data),
    onSuccess: (data) =>
      toast.success(data.confirmed ? "Seu e-mail já está confirmado." : "Enviamos um novo link para o seu e-mail."),
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível reenviar agora. Tente mais tarde.")),
  });

  if (!user || user.email_verified !== false) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-info-soft px-4 py-2.5 text-[13.5px] text-info md:px-7"
    >
      <MailCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        Confirme seu e-mail pelo link que enviamos para <b className="font-medium">{user.email}</b>.
      </span>
      <button
        type="button"
        onClick={() => resend.mutate()}
        disabled={resend.isPending || resend.isSuccess}
        className="shrink-0 rounded-full border border-info/30 px-3 py-1 text-[13px] font-medium hover:bg-info/10 disabled:opacity-60"
      >
        {resend.isSuccess ? "Link reenviado" : "Reenviar link"}
      </button>
    </div>
  );
}
