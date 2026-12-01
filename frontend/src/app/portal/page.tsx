import { PortalLogin } from "@/features/patient-portal/portal-login";

export default async function PortalPage({ searchParams }: { searchParams: Promise<{ sessao?: string }> }) {
  const { sessao } = await searchParams;
  return (
    <PortalLogin notice={sessao === "encerrada" ? "Sua sessão terminou. Peça um novo link para entrar de novo." : undefined} />
  );
}
