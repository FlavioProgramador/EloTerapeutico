"use client";

import * as React from "react";
import { HandCoins, HeartHandshake, Pencil, Plus, Stethoscope, Trash2, UserRound, UsersRound } from "lucide-react";
import { isAxiosError } from "axios";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { BareCurrencyInput } from "@/components/ui/currency-input";
import { EmptyState } from "@/components/ui/empty-state";
import { SwitchRow } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { type PayoutKind, type PayoutRule, type PayoutRules, usePayoutRuleActions, usePayoutRules } from "@/features/financeiro/hooks/use-payouts";
import { compareRules, formatPercent, parsePercent, type PayoutTarget, ruleTarget } from "@/features/financeiro/payout-rules";
import { PatientCombobox } from "@/features/patients/components/patient-combobox";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";
import { formatBRL, moneyError, toApiMoney, toInputMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useCatalog } from "../catalogs";
import { EditorActions } from "../components/catalog-list";
import { Field, ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";

const TARGETS: Array<{ id: PayoutTarget; label: string; icon: typeof HandCoins }> = [
  { id: "default", label: "Todas as sessões", icon: UsersRound },
  { id: "service_type", label: "Um tipo", icon: Stethoscope },
  { id: "insurance", label: "Um convênio", icon: HeartHandshake },
  { id: "patient", label: "Um paciente", icon: UserRound },
];

const value = (rule: PayoutRule) => (rule.kind === "percent" ? formatPercent(rule.value) : formatBRL(rule.value));

function ruleTitle(rule: PayoutRule) {
  return rule.patient_name || rule.insurance_name || rule.service_type_name || (rule.therapist ? "Todas as sessões" : "Padrão da clínica");
}

export function PayoutSection() {
  const query = usePayoutRules();
  const { remove, settings } = usePayoutRuleActions();
  const confirm = useConfirm();
  const [editing, setEditing] = React.useState<PayoutRule | "new" | null>(null);

  if (query.isLoading) return <SectionSkeleton />;
  if (isAxiosError(query.error) && query.error.response?.status === 403) {
    return (
      <ReadOnlyNotice>
        As regras de repasse são da gestão financeira. Os seus fechamentos aparecem em Financeiro, Repasses.
      </ReadOnlyNotice>
    );
  }
  if (query.isError || !query.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(query.error, "Não foi possível carregar as regras de repasse.")}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const data = query.data;
  const rules = [...data.rules].sort((a, b) => compareRules(a, b) || ruleTitle(a).localeCompare(ruleTitle(b), "pt-BR"));
  const auto = settings.isPending ? { ...data.settings, ...settings.variables } : data.settings;

  async function removeRule(rule: PayoutRule) {
    const ok = await confirm({
      title: "Remover esta regra?",
      description: "Fechamentos já gerados não mudam.",
      confirmLabel: "Remover",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(rule.id);
      toast.success("Regra removida.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível remover."));
    }
  }

  const saveSettings = (payload: Parameters<typeof settings.mutate>[0]) =>
    settings.mutate(payload, {
      onSuccess: () => toast.success("Fechamento automático atualizado."),
      onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")),
    });

  return (
    <div className="space-y-5">
      {!data.can_manage ? <ReadOnlyNotice>Seu papel permite ver as regras, mas não alterar.</ReadOnlyNotice> : null}
      <SettingsCard
        title="Regras"
        description="Quanto cada profissional recebe por sessão realizada. Se mais de uma servir, vale a que estiver mais acima."
        action={
          data.can_manage ? (
            <Button type="button" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Nova regra
            </Button>
          ) : undefined
        }
      >
        {rules.length === 0 ? (
          <EmptyState
            icon={<HandCoins />}
            title="Nenhuma regra ainda"
            description="Sem regra, a sessão não gera repasse. Comece por um padrão para a clínica e depois crie exceções."
          />
        ) : (
          <ol className="divide-y divide-border">
            {rules.map((rule) => {
              const Icon = TARGETS.find((item) => item.id === ruleTarget(rule))?.icon ?? HandCoins;
              return (
                <li key={rule.id} className="flex items-center gap-3 py-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{ruleTitle(rule)}</span>
                    <span className="block text-xs text-muted-foreground">{rule.therapist_name || "Todos os profissionais"}</span>
                  </span>
                  <b className="font-medium tabular-nums">{Number(rule.value) === 0 ? "Sem repasse" : value(rule)}</b>
                  {data.can_manage ? (
                    <>
                      <button type="button" className={iconButton} aria-label={`Editar regra: ${ruleTitle(rule)}`} onClick={() => setEditing(rule)}>
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        className={cn(iconButton, "hover:bg-danger-soft hover:text-danger")}
                        aria-label={`Remover regra: ${ruleTitle(rule)}`}
                        onClick={() => void removeRule(rule)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </SettingsCard>

      <SettingsCard
        title="Fechamento automático"
        description="No dia escolhido, o Elo monta os rascunhos do mês anterior. Nada é confirmado nem pago sozinho."
      >
        <SwitchRow
          title="Gerar rascunhos todo mês"
          description={auto.auto_draft ? `Todo dia ${auto.draft_day}, com as sessões do mês anterior.` : "Desligado."}
          checked={auto.auto_draft}
          onChange={(checked: boolean) => {
            if (data.can_manage && !settings.isPending) saveSettings({ auto_draft: checked });
          }}
        />
        {auto.auto_draft ? (
          <label className="mt-4 flex items-center gap-3 text-[13px] font-medium">
            Dia do mês
            <select
              className={cn(fieldSelectClass, "w-24")}
              disabled={!data.can_manage || settings.isPending}
              value={auto.draft_day}
              onChange={(event) => saveSettings({ draft_day: Number(event.target.value) })}
            >
              {Array.from({ length: 28 }, (_, index) => (
                <option key={index} value={index + 1}>
                  {index + 1}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Link href="/dashboard/financeiro?aba=repasses" className="mt-4 inline-block rounded text-sm font-medium text-primary hover:underline">
          Ver fechamentos no Financeiro
        </Link>
      </SettingsCard>
      {editing ? <RuleEditor rule={editing === "new" ? undefined : editing} data={data} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        on ? "border-primary bg-primary-soft font-medium text-primary" : "border-border hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

function RuleEditor({ rule, data, onClose }: { rule?: PayoutRule; data: PayoutRules; onClose: () => void }) {
  const { save } = usePayoutRuleActions();
  const insurances = useCatalog("insurances");
  const types = useCatalog("serviceTypes");
  const [target, setTarget] = React.useState<PayoutTarget>(rule ? ruleTarget(rule) : "default");
  const [therapist, setTherapist] = React.useState(String(rule?.therapist ?? ""));
  const [patient, setPatient] = React.useState<number | undefined>(rule?.patient ?? undefined);
  const [insurance, setInsurance] = React.useState(String(rule?.insurance ?? ""));
  const [type, setType] = React.useState(String(rule?.service_type ?? ""));
  const [kind, setKind] = React.useState<PayoutKind>(rule?.kind ?? "percent");
  const [percent, setPercent] = React.useState(rule?.kind === "percent" ? formatPercent(rule.value).replace("%", "") : "");
  const [fixed, setFixed] = React.useState(rule?.kind === "fixed" ? toInputMoney(rule.value) : "");
  const [errors, setErrors] = React.useState<FieldErrors>({});

  async function submit() {
    const local: FieldErrors = {};
    const percentValue = parsePercent(percent);
    if (kind === "percent" && percentValue === null) local.value = "De 0 a 100, com até duas casas.";
    if (kind === "fixed") {
      const message = moneyError(fixed, { min: 0, label: "o valor" });
      if (message) local.value = message;
    }
    if (target === "patient" && !patient) local.patient = "Escolha o paciente.";
    if (target === "insurance" && !insurance) local.insurance = "Escolha o convênio.";
    if (target === "service_type" && !type) local.service_type = "Escolha o tipo.";
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await save.mutateAsync({
        id: rule?.id,
        data: {
          therapist: therapist ? Number(therapist) : null,
          patient: target === "patient" ? (patient ?? null) : null,
          insurance: target === "insurance" ? Number(insurance) : null,
          service_type: target === "service_type" ? Number(type) : null,
          kind,
          value: kind === "percent" ? (percentValue as string) : toApiMoney(fixed),
        },
      });
      toast.success("Regra salva.");
      onClose();
    } catch (error) {
      const fields = fieldErrorsFrom(error);
      setErrors(fields);
      toast.error(fields.target || getPublicErrorMessage(error, "Não foi possível salvar a regra."));
    }
  }

  const ready = (items: Array<{ id: number; name: string; is_active: boolean }> | undefined, current: string) =>
    (items ?? []).filter((item) => item.is_active || String(item.id) === current);

  return (
    <Modal isOpen onClose={onClose} title={rule ? "Editar regra" : "Nova regra"} description="Vale para os próximos fechamentos.">
      <form
        noValidate
        className="grid gap-5 text-foreground"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium">Vale para</span>
          <div role="radiogroup" aria-label="Vale para" className="grid grid-cols-2 gap-2">
            {TARGETS.map((item) => (
              <Choice key={item.id} on={target === item.id} onClick={() => setTarget(item.id)}>
                <item.icon className="size-4" aria-hidden="true" />
                {item.label}
              </Choice>
            ))}
          </div>
          {errors.target ? (
            <p role="alert" className="text-xs text-danger">
              {errors.target}
            </p>
          ) : null}
        </div>
        {target === "patient" ? (
          <PatientCombobox
            value={patient}
            onChange={setPatient}
            error={errors.patient}
            required
            patients={rule?.patient ? [{ id: rule.patient, full_name: rule.patient_name }] : []}
          />
        ) : null}
        {target === "insurance" ? (
          <Field label="Convênio" required error={errors.insurance}>
            {(props) => (
              <select {...props} className={fieldSelectClass} value={insurance} onChange={(e) => setInsurance(e.target.value)}>
                <option value="">Escolha</option>
                {ready(insurances.data, insurance).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        {target === "service_type" ? (
          <Field label="Tipo de atendimento" required error={errors.service_type}>
            {(props) => (
              <select {...props} className={fieldSelectClass} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Escolha</option>
                {ready(types.data, type).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        <Field label="Profissional" error={errors.therapist}>
          {(props) => (
            <select {...props} className={fieldSelectClass} value={therapist} onChange={(e) => setTherapist(e.target.value)}>
              <option value="">Todos os profissionais</option>
              {rule?.therapist && !data.professionals.some((item) => item.id === rule.therapist) ? (
                <option value={rule.therapist}>{rule.therapist_name}</option>
              ) : null}
              {data.professionals.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium">Recebe</span>
            <div role="radiogroup" aria-label="Recebe" className="grid grid-cols-2 gap-2">
              <Choice on={kind === "percent"} onClick={() => setKind("percent")}>
                Percentual
              </Choice>
              <Choice on={kind === "fixed"} onClick={() => setKind("fixed")}>
                Valor fixo
              </Choice>
            </div>
          </div>
          {kind === "percent" ? (
            <Field label="Percentual da sessão" required error={errors.value} hint="Use 0 para não repassar.">
              {(props) => (
                <input {...props} inputMode="decimal" placeholder="50" className={fieldControlClass} value={percent} onChange={(e) => setPercent(e.target.value)} />
              )}
            </Field>
          ) : (
            <Field label="Valor por sessão" required error={errors.value}>
              {(props) => <BareCurrencyInput {...props} className={fieldControlClass} value={fixed} onChange={(e) => setFixed(e.target.value)} />}
            </Field>
          )}
        </div>
        <EditorActions saving={save.isPending} onClose={onClose} />
      </form>
    </Modal>
  );
}
