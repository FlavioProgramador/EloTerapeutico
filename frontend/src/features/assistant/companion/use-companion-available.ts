import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { can } from "@/features/organizations/capabilities";

import { getAssistantStatus } from "../api";
import { useMascotVisible } from "../mascot-preference";

/**
 * O mascote só aparece para quem pode usar a Lia agora: papel, plano e provedor.
 * Quem não pode não vê propaganda no canto; o servidor continua validando tudo.
 */
export function useCompanionAvailable() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const { activeMembership } = useOrganization();
  const visible = useMascotVisible();
  // O painel ainda renderiza uma vez ao sair, com o vínculo antigo: sem este teste, a
  // consulta iria sem sessão, daria 401 e recarregaria a página.
  const wanted =
    isAuthenticated && visible && can(activeMembership, "assistant.use") && !pathname.startsWith("/dashboard/lia");
  const status = useQuery({
    queryKey: ["assistant", "status"],
    queryFn: getAssistantStatus,
    staleTime: 60_000,
    enabled: wanted,
  });
  return wanted && Boolean(status.data?.configured && status.data.allowed);
}
