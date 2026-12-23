import { ActionLink, PageMessage } from "@/components/page-fallback/page-message";

/** `notFound()` chamado por uma tela do painel: o menu continua visível. */
export default function DashboardNotFound() {
  return (
    <div className="grid min-h-full place-items-center">
      <PageMessage
        title="Não encontramos esta página"
        description="O item pode ter sido removido ou o endereço estar incompleto. Confira o link ou siga pelo menu."
        actions={<ActionLink href="/dashboard">Voltar para a visão geral</ActionLink>}
      />
    </div>
  );
}
