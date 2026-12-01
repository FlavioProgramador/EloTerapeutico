import { PortalEnter } from "@/features/patient-portal/portal-enter";

export default async function PortalEnterPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <PortalEnter token={typeof token === "string" ? token : ""} />;
}
