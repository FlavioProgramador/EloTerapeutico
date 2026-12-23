import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAuth } from "@/contexts/auth";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

/** Pede um novo link de confirmação do e-mail da conta. */
export function useResendConfirmation() {
  const { updateUser } = useAuth();
  return useMutation({
    mutationFn: () => api.post<{ sent?: boolean; confirmed?: boolean }>("auth/email/resend/").then((response) => response.data),
    onSuccess: (data) => {
      if (data.confirmed) updateUser({ email_verified: true });
      toast.success(data.confirmed ? "Seu e-mail já está confirmado." : "Enviamos um novo link para o seu e-mail.");
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível reenviar agora. Tente mais tarde.")),
  });
}
