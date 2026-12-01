import type { AgendaRoom, AppointmentModality, AppointmentType } from "../../types";
import { Field, SectionLabel, fieldClass } from "../agenda-ui";
import type {
  AppointmentFormSetter,
  AppointmentFormState,
} from "./appointment-form.types";
import { BareCurrencyInput } from "@/components/ui/currency-input";
import type { BookingSuggestion, ServiceType } from "@/features/settings/catalogs";
import { toApiMoney, toInputMoney } from "@/lib/money";

interface AppointmentDetailsSectionProps {
  form: AppointmentFormState;
  setForm: AppointmentFormSetter;
  rooms: AgendaRoom[];
  serviceTypes: ServiceType[];
  /** De onde veio o valor sugerido. */
  valueSource?: BookingSuggestion["source"];
}

const SOURCE_LABELS = {
  insurance: "Valor do convênio",
  patient: "Valor do paciente",
  service_type: "Valor do tipo de atendimento",
  default: "Valor padrão do profissional",
} as const;

export function AppointmentDetailsSection({
  form,
  setForm,
  rooms,
  serviceTypes,
  valueSource,
}: AppointmentDetailsSectionProps) {
  const online = form.modality === "online";
  const usableRooms = rooms.filter(
    (room) => room.is_active && (online ? room.is_virtual : form.modality === "hybrid" || !room.is_virtual),
  );
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <SectionLabel>Detalhes</SectionLabel>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Duração">
          <select
            value={form.duration}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                duration: event.target.value,
              }))
            }
            className={fieldClass}
          >
            {[...new Set([30, 45, 50, 60, 90, 120, Number(form.duration) || 50])]
              .sort((a, b) => a - b)
              .map((value) => (
              <option key={value} value={value}>
                {value} min
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tipo">
          <select
            value={form.serviceType || String(serviceTypes.find((item) => item.kind === form.appointmentType && item.is_system)?.id ?? "")}
            onChange={(event) => {
              const type = serviceTypes.find((item) => String(item.id) === event.target.value);
              if (!type) return;
              setForm((current) => ({
                ...current,
                serviceType: String(type.id),
                appointmentType: type.kind as AppointmentType,
                duration: String(type.duration_minutes),
              }));
            }}
            className={fieldClass}
          >
            {serviceTypes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Modalidade">
          <select
            value={form.modality}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                modality: event.target.value as AppointmentModality,
                // Sala física não serve para online, nem virtual para presencial.
                room: "",
              }))
            }
            className={fieldClass}
          >
            <option value="in_person">Presencial</option>
            <option value="online">Online</option>
            <option value="hybrid">Híbrida</option>
          </select>
        </Field>
        <Field label="Sala">
          <select
            value={form.room}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                room: event.target.value,
              }))
            }
            className={fieldClass}
            disabled={online && usableRooms.length === 0}
          >
            <option value="">Sem sala</option>
            {usableRooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Valor da sessão">
        <BareCurrencyInput
          value={toInputMoney(form.sessionValue)}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              sessionValue: toApiMoney(event.target.value),
              valueTouched: true,
            }))
          }
          className={fieldClass}
        />
        {valueSource && !form.valueTouched ? (
          <span className="mt-1 block text-xs text-muted-foreground">{SOURCE_LABELS[valueSource]}. Você pode alterar.</span>
        ) : null}
      </Field>
    </section>
  );
}
