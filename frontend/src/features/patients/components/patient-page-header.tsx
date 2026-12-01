import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { useOrganization } from "@/contexts/organization";
import { can } from "@/features/organizations/capabilities";

export function PatientPageHeader({ onNew }: { onNew: () => void }) {
  const { activeMembership } = useOrganization();
  return (
    <PageHeader
      title="Pacientes"
      description="Cadastro, contato e situação de cada pessoa atendida."
      actions={
        can(activeMembership, "patients.create") ? (
          <Button onClick={onNew} leftIcon={<Plus className="h-4 w-4" />}>
            Novo paciente
          </Button>
        ) : undefined
      }
    />
  );
}
