"use client";

import { useId, useMemo } from "react";

import { useOrganization } from "@/contexts/organization";
import { isOwnOnly } from "@/features/organizations/capabilities";
import { todayISO } from "@/lib/utils";

import { usePatientFormState } from "../hooks/use-patient-form-state";
import { usePatientFormSubmit } from "../hooks/use-patient-form-submit";
import { applyPatientFormApiErrors } from "./patient-form-api-errors";
import { PatientFormDrawerShell } from "./patient-form-drawer-shell";
import { AddressSection } from "./patient-form-sections/address-section";
import { AdditionalFieldsSection, NotesSection } from "./patient-form-sections/additional-and-notes-sections";
import { AttendanceSection } from "./patient-form-sections/attendance-section";
import {
  EmergencyContactSection,
  FinancialResponsibleSection,
  GuardianSection,
} from "./patient-form-sections/contacts-sections";
import { PatientFormProvider } from "./patient-form-sections/fields";
import { PersonalSection } from "./patient-form-sections/personal-section";

interface Props {
  open: boolean;
  patientId?: number;
  onClose: () => void;
  onSaved: (patientId: number) => void;
}

/** Cadastro e edição de paciente: estado em usePatientFormState, seções em patient-form-sections/. */
export function PatientFormDrawer(props: Props) {
  const state = usePatientFormState(props.open, props.patientId, false, props.onClose);
  const baseId = useId();
  const today = useMemo(() => todayISO(), []);
  const submit = usePatientFormSubmit({
    patientId: props.patientId,
    form: state.form,
    onClose: props.onClose,
    onSaved: props.onSaved,
    onError: (error) => applyPatientFormApiErrors(error, state.form),
  });
  const { activeMembership } = useOrganization();
  const ownOnly = isOwnOnly(activeMembership, "patients");
  const formContext = useMemo(() => ({ form: state.form, baseId, today }), [state.form, baseId, today]);

  const close = () => {
    if (!submit.pending) state.close();
  };

  return (
    <PatientFormDrawerShell
      open={props.open}
      title={submit.editing ? "Editar Paciente" : "Novo Paciente"}
      dirty={state.form.formState.isDirty}
      submitting={submit.pending}
      submitLabel={submit.editing ? "Salvar Alterações" : "Cadastrar Paciente"}
      onClose={close}
      onSubmit={submit.submit}
    >
      {submit.editing && state.patientQuery.isLoading ? (
        <div className="space-y-4" aria-busy="true">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-32 animate-pulse rounded-xl bg-secondary" />
          ))}
        </div>
      ) : (
        <PatientFormProvider value={formContext}>
          <form onSubmit={submit.submit} className="space-y-6 pb-8" noValidate>
            <PersonalSection
              preview={state.preview}
              currentPhoto={state.patientQuery.data?.photo ?? null}
              onPhotoChange={state.changePhoto}
              onPhotoRemove={state.removePhoto}
            />
            <AttendanceSection
              professionals={state.professionalsQuery.data ?? []}
              ownOnly={ownOnly}
              currentUserName={state.user?.full_name}
            />
            <AddressSection />
            <EmergencyContactSection />
            {state.isMinor && <GuardianSection />}
            <FinancialResponsibleSection />
            <AdditionalFieldsSection />
            <NotesSection />

            <button type="submit" className="sr-only">
              Salvar
            </button>
          </form>
        </PatientFormProvider>
      )}
    </PatientFormDrawerShell>
  );
}
