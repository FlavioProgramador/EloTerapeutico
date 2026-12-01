import { redirect } from "next/navigation";

/** Rota antiga: as configurações agora ficam numa tela só, por seção. */
export default function LegacySettingsRoute() {
  redirect("/dashboard/configuracoes?tab=atendimento");
}
