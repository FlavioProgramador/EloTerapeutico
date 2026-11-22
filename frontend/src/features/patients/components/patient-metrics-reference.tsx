import { Cake, UserCheck, UsersRound } from "lucide-react";

import { StatCard } from "@/components/ui/stat-card";

interface Props {
  total: number;
  active: number;
  birthdays: number;
  loading: boolean;
}

export function PatientMetricsReference(props: Props) {
  return (
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-3" aria-label="Indicadores de pacientes">
      <StatCard label="Pacientes ativos" value={props.active} detail="Em acompanhamento" icon={UserCheck} loading={props.loading} />
      <StatCard label="Total cadastrado" value={props.total} detail="Inclui inativos e altas" icon={UsersRound} loading={props.loading} />
      <StatCard label="Aniversariantes" value={props.birthdays} detail="Neste mês" icon={Cake} loading={props.loading} />
    </section>
  );
}
