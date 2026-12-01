import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

export function PatientPageHeader({ onNew }: { onNew: () => void }) {
  return (
    <PageHeader
      title="Pacientes"
      description="Cadastro, contato e situação de cada pessoa atendida."
      actions={
        <Button onClick={onNew} leftIcon={<Plus className="h-4 w-4" />}>
          Novo paciente
        </Button>
      }
    />
  );
}
