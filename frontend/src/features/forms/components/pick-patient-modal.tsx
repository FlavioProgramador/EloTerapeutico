"use client";

import { useDeferredValue, useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SearchField } from "@/components/ui/search-field";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { canManagePatient, canOpenRecord } from "@/features/organizations/capabilities";
import { usePatients } from "@/features/patients/hooks/use-patients";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { type IssuedFormLink, usePatientFormActions } from "../patient-forms";
import type { TherapeuticForm } from "../types";
import { IssuedLink, type SendFormPatient } from "./send-form-modal";

const asPatient = (item: { id: number; full_name: string; phone?: string | null; whatsapp?: string | null; email?: string | null }): SendFormPatient => ({
  id: item.id,
  name: item.full_name,
  phone: item.phone,
  whatsapp: item.whatsapp,
  email: item.email,
});

/** Enviar a partir do módulo: o formulário já está escolhido, falta o paciente. */
export function PickPatientModal({ form, onClose }: { form: TherapeuticForm; onClose: () => void }) {
  const { user } = useAuth();
  const { activeMembership } = useOrganization();
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const [patient, setPatient] = useState<SendFormPatient | null>(null);
  const [issued, setIssued] = useState<IssuedFormLink | null>(null);
  const query = usePatients({ status: "active", search: term || undefined, page_size: 30 });
  const { send, email } = usePatientFormActions(patient?.id ?? 0);

  const reachable = (query.data?.results ?? []).filter(
    (item) => canManagePatient(activeMembership, item, user?.id) && canOpenRecord(activeMembership, item, user?.id),
  );

  async function issue() {
    try {
      setIssued(await send.mutateAsync({ form: form.id }));
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível gerar o link."));
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={patient ? form.name : "Para quem você quer enviar?"}
      description={patient ? (issued ? `Link pessoal de ${patient.name}.` : undefined) : form.name}
    >
      {patient && issued ? (
        <IssuedLink
          patient={patient}
          issued={issued}
          emailing={email.isPending}
          onEmail={() => email.mutateAsync(issued.id)}
          onBack={() => {
            setIssued(null);
            setPatient(null);
          }}
          onClose={onClose}
        />
      ) : patient ? (
        <div className="grid gap-5 text-sm">
          <p>
            Gerar o link para <b className="font-medium text-foreground">{patient.name}</b>? Ele responde pelo celular, sem senha, e as
            respostas chegam no prontuário.
          </p>
          <div className="flex justify-between gap-2 border-t border-border pt-4">
            <Button variant="ghost" onClick={() => setPatient(null)}>
              Voltar
            </Button>
            <Button isLoading={send.isPending} onClick={() => void issue()}>
              Gerar link
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3">
          <SearchField value={search} onChange={setSearch} placeholder="Buscar paciente" className="sm:max-w-none" />
          {query.isError ? (
            <div role="alert" className="grid justify-items-start gap-3 text-sm">
              Não foi possível carregar os pacientes.
              <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                Tentar de novo
              </Button>
            </div>
          ) : query.isLoading ? (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando pacientes…
            </p>
          ) : reachable.length ? (
            <ul className="-mx-2 max-h-80 overflow-y-auto">
              {reachable.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setPatient(asPatient(item))}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">{item.full_name}</span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {term ? "Nenhum paciente com esse nome." : "Nenhum paciente ativo que você possa atender."}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
