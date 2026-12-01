"use client";

import type { ReactNode } from "react";
import {
  ArrowLeft,
  CalendarPlus,
  ClipboardList,
  Edit2,
  Mail,
  MapPin,
  Phone,
  Trash2,
  UserRound,
} from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Badge, getPatientStatusVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SensitiveValue } from "@/components/ui/sensitive-value";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { can, canManagePatient, canOpenRecord } from "@/features/organizations/capabilities";
import { PatientFormDrawer } from "@/features/patients/components/patient-form-drawer";
import { PatientRegistrationCard } from "@/features/patients/components/patient-registration-card";
import {
  useDeletePatient,
  usePatient,
} from "@/features/patients/hooks/use-patients";
import {
  maskAddress,
  maskCpf,
  maskDate,
  maskEmail,
  maskPhone,
} from "@/lib/privacy/masks";
import { useConfirm } from "@/components/ui/confirm-dialog";

function Detail({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="mt-1 text-sm font-medium text-foreground">
        {value || "Não informado"}
      </div>
    </div>
  );
}

function addressLabel(value: unknown) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return undefined;
  const address = value as Record<string, string | undefined>;
  return [
    address.street,
    address.number,
    address.neighborhood,
    address.city,
    address.state,
  ]
    .filter(Boolean)
    .join(", ");
}

export default function PatientDetailPage() {
  const confirm = useConfirm();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { activeMembership } = useOrganization();
  const patientId = Number(params.id);
  const [editOpen, setEditOpen] = useState(false);
  const patientQuery = usePatient(patientId);
  const deleteMutation = useDeletePatient();
  const patient = patientQuery.data;

  if (patientQuery.isLoading) {
    return (
      <div
        className="h-[34rem] animate-pulse rounded-xl bg-secondary"
        aria-label="Carregando dados do paciente"
      />
    );
  }

  if (!patient || patientQuery.isError) {
    return (
      <div className="rounded-xl border border-dashed border-border p-12 text-center">
        <h1 className="text-base font-bold text-foreground">
          Paciente não encontrado
        </h1>
        <Button
          className="mt-4"
          variant="outline"
          onClick={() => router.push("/dashboard/patients")}
        >
          Voltar para pacientes
        </Button>
      </div>
    );
  }

  const canManage = canManagePatient(activeMembership, patient, user?.id);
  const canAccessRecords = canOpenRecord(activeMembership, patient, user?.id);
  const address = addressLabel(patient.address);
  const createdAt = patient.created_at
    ? new Date(patient.created_at).toLocaleDateString("pt-BR")
    : "Não informado";

  const archive = async () => {
    if (
      !(await confirm({
        title: "Arquivar este cadastro?",
        description: `${patient.full_name} sai da lista de pacientes ativos. O histórico e o prontuário são preservados.`,
        confirmLabel: "Arquivar",
        tone: "danger",
      }))
    ) {
      return;
    }
    deleteMutation.mutate(patient.id, {
      onSuccess: () => router.push("/dashboard/patients"),
    });
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={() => router.push("/dashboard/patients")}
        className="flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar para pacientes
      </button>

      <header className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 place-items-center rounded-full border border-primary/25 bg-primary/10 text-lg font-bold text-primary">
            {patient.full_name.charAt(0).toUpperCase()}
          </span>
          <div>
            <h1 className="text-xl font-bold text-foreground">
              {patient.social_name || patient.full_name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant={getPatientStatusVariant(patient.status)}>
                {patient.status_display || patient.status}
              </Badge>
              <span className="text-xs text-muted-foreground">
                Cadastrado em {createdAt}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canAccessRecords && (
            <Button
              size="sm"
              onClick={() => router.push(`/dashboard/records/${patient.id}`)}
              leftIcon={<ClipboardList className="h-4 w-4" />}
            >
              Ver prontuário
            </Button>
          )}
          {can(activeMembership, "scheduling.manage") && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                router.push(`/dashboard/agenda?patient=${patient.id}`)
              }
              leftIcon={<CalendarPlus className="h-4 w-4" />}
            >
              Agendar consulta
            </Button>
          )}
          {canManage && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditOpen(true)}
              leftIcon={<Edit2 className="h-4 w-4" />}
            >
              Editar cadastro
            </Button>
          )}
          {canManage && can(activeMembership, "patients.archive") && (
            <Button
              size="sm"
              variant="destructive"
              onClick={archive}
              isLoading={deleteMutation.isPending}
              leftIcon={<Trash2 className="h-4 w-4" />}
            >
              Arquivar
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-5 xl:col-span-2">
          <h2 className="flex items-center gap-2 border-b border-border pb-3 text-base font-semibold">
            <UserRound
              className="h-4 w-4 text-primary"
              aria-hidden="true"
            />{" "}
            Dados cadastrais
          </h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <Detail label="Nome completo" value={patient.full_name} />
            <Detail
              label="CPF"
              value={
                <SensitiveValue
                  maskedValue={
                    patient.masked_cpf || maskCpf(patient.formatted_cpf)
                  }
                  revealLabel="CPF"
                />
              }
            />
            <Detail
              label="Nascimento"
              value={
                <SensitiveValue maskedValue={maskDate(patient.birth_date)} />
              }
            />
            <Detail label="Terapeuta" value={patient.therapist_name} />
            <Detail label="Modalidade" value={patient.modality} />
            <Detail label="Pagador" value={patient.payer_type} />
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="border-b border-border pb-3 text-base font-semibold">
            Contato
          </h2>
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-2 text-sm text-foreground">
              <Phone
                className="h-4 w-4 text-primary"
                aria-hidden="true"
              />
              <SensitiveValue maskedValue={maskPhone(patient.phone)} />
            </div>
            <div className="flex items-center gap-2 text-sm text-foreground">
              <Mail
                className="h-4 w-4 text-primary"
                aria-hidden="true"
              />
              <SensitiveValue maskedValue={maskEmail(patient.email)} />
            </div>
            <div className="flex items-start gap-2 text-sm text-foreground">
              <MapPin
                className="mt-0.5 h-4 w-4 text-primary"
                aria-hidden="true"
              />
              <SensitiveValue maskedValue={maskAddress(address)} />
            </div>
          </div>
        </section>
      </div>

      <PatientRegistrationCard
        patient={{
          id: patient.id,
          name: patient.social_name || patient.full_name,
          phone: patient.phone,
          whatsapp: patient.whatsapp,
          email: patient.email,
        }}
        canManage={canManage}
        openReviewOnLoad={searchParams.get("cadastro") === "revisar"}
      />

      <PatientFormDrawer
        open={editOpen}
        patientId={patient.id}
        onClose={() => setEditOpen(false)}
        onSaved={() => patientQuery.refetch()}
      />
    </div>
  );
}
