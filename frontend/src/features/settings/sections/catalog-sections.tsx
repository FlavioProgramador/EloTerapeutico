"use client";

import * as React from "react";
import { DoorOpen, HeartHandshake, Stethoscope, Tags, Truck, Video } from "lucide-react";
import { toast } from "sonner";

import { useOrganization } from "@/contexts/organization";
import { canManageSection } from "@/features/organizations/capabilities";

import { Button } from "@/components/ui/button";
import { BareCurrencyInput } from "@/components/ui/currency-input";
import { SwitchRow } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";
import { isValidCpfOrCnpj, isValidEmail, isValidPhone, maskCpfCnpj, maskPhone } from "@/lib/masks";
import { formatBRL, parseMoney, toApiMoney, toInputMoney } from "@/lib/money";

import {
  useCatalog,
  useCatalogMutations,
  useSupplierBank,
  useUpdateSupplierBank,
  type ClinicRoom,
  type ExpenseCategory,
  type HealthInsurance,
  type ServiceType,
  type Supplier,
} from "../catalogs";
import { BankFields, validateBank } from "../components/bank-fields";
import { CatalogList, ColorPicker, EditorActions } from "../components/catalog-list";
import { Field, SectionError, SectionSkeleton, useFormState } from "../components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import type { PaymentDetails } from "../types";

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
      {children}
    </span>
  );
}

function Swatch({ color, children }: { color: string; children?: React.ReactNode }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: color }} aria-hidden="true">
      {children}
    </span>
  );
}

/** Envia o formulário da janela e traduz os erros por campo. */
function useEditorSave(onSaved: () => void, message: string) {
  const [errors, setErrors] = React.useState<FieldErrors>({});
  async function run(action: () => Promise<unknown>, local: FieldErrors) {
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await action();
      toast.success(message);
      onSaved();
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }
  return { errors, run };
}

const nameError = (name: string): FieldErrors => (name.trim() ? {} : { name: "Informe o nome." });

/* ── Tipos de atendimento ─────────────────────────────────────────────────── */

export function ServiceTypesSection() {
  const { activeMembership } = useOrganization();
  const query = useCatalog("serviceTypes");
  const { save, remove } = useCatalogMutations("serviceTypes");
  return (
    <CatalogList<ServiceType>
      title="Tipos de atendimento"
      description="Aparecem ao agendar e já sugerem a duração e o valor."
      addLabel="Novo tipo"
      icon={<Stethoscope />}
      emptyTitle="Nenhum tipo ativo"
      emptyDescription="Cadastre os atendimentos que a clínica oferece."
      query={query}
      canManage={canManageSection(activeMembership, "service_types")}
      leading={() => (
        <Badge>
          <Stethoscope className="size-[18px]" />
        </Badge>
      )}
      details={(item) => `${item.duration_minutes} min · ${item.default_value ? formatBRL(Number(item.default_value)) : "valor não definido"}`}
      onRemove={(id) => remove.mutateAsync(id)}
      onReactivate={(item) => save.mutateAsync({ id: item.id, data: { is_active: true } })}
      editor={(item, close) => <ServiceTypeEditor item={item} onClose={close} />}
    />
  );
}

function ServiceTypeEditor({ item, onClose }: { item?: ServiceType; onClose: () => void }) {
  const { save } = useCatalogMutations("serviceTypes");
  const { errors, run } = useEditorSave(onClose, "Tipo de atendimento salvo.");
  const [name, setName] = React.useState(item?.name ?? "");
  const [duration, setDuration] = React.useState(String(item?.duration_minutes ?? 50));
  const [value, setValue] = React.useState(item?.default_value ? toInputMoney(item.default_value) : "");
  return (
    <Modal isOpen onClose={onClose} title={item ? "Editar tipo" : "Novo tipo de atendimento"}>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const minutes = Number(duration);
          const local = nameError(name);
          if (!Number.isInteger(minutes) || minutes < 15 || minutes > 240) local.duration_minutes = "De 15 a 240 minutos.";
          void run(
            () =>
              save.mutateAsync({
                id: item?.id,
                data: { name: name.trim(), duration_minutes: minutes, default_value: value ? toApiMoney(value) : null },
              }),
            local,
          );
        }}
      >
        <Field label="Nome" required error={errors.name}>
          {(props) => <input {...props} autoFocus maxLength={80} placeholder="Avaliação inicial" className={fieldControlClass} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Duração (min)" required error={errors.duration_minutes}>
            {(props) => <input {...props} type="number" min={15} max={240} step={5} className={fieldControlClass} value={duration} onChange={(e) => setDuration(e.target.value)} />}
          </Field>
          <Field label="Valor padrão" optional error={errors.default_value} hint="Usado quando o paciente não tem valor próprio.">
            {(props) => <BareCurrencyInput {...props} className={fieldControlClass} value={value} onChange={(e) => setValue(e.target.value)} />}
          </Field>
        </div>
        <EditorActions saving={save.isPending} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ── Convênios ────────────────────────────────────────────────────────────── */

export function InsurancesSection() {
  const { activeMembership } = useOrganization();
  const query = useCatalog("insurances");
  const { save, remove } = useCatalogMutations("insurances");
  return (
    <CatalogList<HealthInsurance>
      title="Convênios"
      description="Remova os que não atende e defina quanto cada um paga por atendimento."
      addLabel="Novo convênio"
      icon={<HeartHandshake />}
      emptyTitle="Nenhum convênio ativo"
      emptyDescription="Adicione um convênio para usar nos pacientes."
      query={query}
      canManage={canManageSection(activeMembership, "insurances")}
      leading={() => (
        <Badge>
          <HeartHandshake className="size-[18px]" />
        </Badge>
      )}
      details={(item) =>
        item.prices.length ? `${item.prices.length} ${item.prices.length === 1 ? "valor definido" : "valores definidos"}` : "valores não definidos"
      }
      onRemove={(id) => remove.mutateAsync(id)}
      onReactivate={(item) => save.mutateAsync({ id: item.id, data: { is_active: true } })}
      editor={(item, close) => <InsuranceEditor item={item} onClose={close} />}
    />
  );
}

function InsuranceEditor({ item, onClose }: { item?: HealthInsurance; onClose: () => void }) {
  const types = useCatalog("serviceTypes");
  const { save } = useCatalogMutations("insurances");
  const { errors, run } = useEditorSave(onClose, "Convênio salvo.");
  const [name, setName] = React.useState(item?.name ?? "");
  const [prices, setPrices] = React.useState<Record<number, string>>(() =>
    Object.fromEntries((item?.prices ?? []).map((price) => [price.service_type, toInputMoney(price.amount)])),
  );
  // Tipo desativado só aparece se já tiver valor, para não ser apagado sem querer.
  const rows = (types.data ?? []).filter((type) => type.is_active || prices[type.id]);
  return (
    <Modal isOpen onClose={onClose} title={item ? "Editar convênio" : "Novo convênio"} description="Deixe em branco o que não for coberto.">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const list = Object.entries(prices)
            .filter(([, amount]) => (parseMoney(amount) ?? 0) > 0)
            .map(([type, amount]) => ({ service_type: Number(type), amount: toApiMoney(amount) }));
          void run(() => save.mutateAsync({ id: item?.id, data: { name: name.trim(), prices: list } }), nameError(name));
        }}
      >
        <Field label="Nome" required error={errors.name} hint={item ? "Renomear atualiza os pacientes deste convênio." : undefined}>
          {(props) => <input {...props} autoFocus={!item} maxLength={120} className={fieldControlClass} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[13px] font-medium text-foreground">Valor por atendimento</legend>
          {types.isLoading ? <SectionSkeleton /> : null}
          {types.isError ? <SectionError message="Não foi possível carregar os tipos." onRetry={() => void types.refetch()} /> : null}
          {rows.map((type) => (
            <label key={type.id} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3 text-sm">
              <span className="truncate">
                {type.name} <span className="text-xs text-muted-foreground">{type.duration_minutes} min</span>
              </span>
              <BareCurrencyInput
                className={fieldControlClass}
                value={prices[type.id] ?? ""}
                onChange={(event) => setPrices((current) => ({ ...current, [type.id]: event.target.value }))}
              />
            </label>
          ))}
          {errors.prices ? <span role="alert" className="text-xs text-danger">{errors.prices}</span> : null}
        </fieldset>
        <EditorActions saving={save.isPending} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ── Salas ────────────────────────────────────────────────────────────────── */

export function RoomsSection() {
  const { activeMembership } = useOrganization();
  const query = useCatalog("rooms");
  const { save, remove } = useCatalogMutations("rooms");
  return (
    <CatalogList<ClinicRoom>
      title="Salas de atendimento"
      description="A cor identifica a sala na agenda. Salas da clínica servem a toda a equipe."
      addLabel="Nova sala"
      icon={<DoorOpen />}
      emptyTitle="Nenhuma sala cadastrada"
      emptyDescription="Cadastre as salas para evitar duas sessões no mesmo lugar."
      query={query}
      canManage={canManageSection(activeMembership, "rooms")}
      leading={(item) => <Swatch color={item.color}>{item.is_virtual ? <Video className="size-[18px]" /> : <DoorOpen className="size-[18px]" />}</Swatch>}
      details={(item) =>
        [item.is_virtual ? "Virtual" : null, item.therapist ? `Só ${item.therapist_name}` : "Toda a equipe", item.location || null]
          .filter(Boolean)
          .join(" · ")
      }
      onRemove={(id) => remove.mutateAsync(id)}
      onReactivate={(item) => save.mutateAsync({ id: item.id, data: { is_active: true } })}
      editor={(item, close) => <RoomEditor item={item} onClose={close} />}
    />
  );
}

function RoomEditor({ item, onClose }: { item?: ClinicRoom; onClose: () => void }) {
  const { save } = useCatalogMutations("rooms");
  const { errors, run } = useEditorSave(onClose, "Sala salva.");
  const [form, setForm] = React.useState({
    name: item?.name ?? "",
    location: item?.location ?? "",
    color: item?.color ?? "#7C6FF0",
    is_virtual: item?.is_virtual ?? false,
    shared: item ? item.therapist === null : true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <Modal isOpen onClose={onClose} title={item ? "Editar sala" : "Nova sala"}>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const { shared, ...data } = form;
          // Sala de um profissional continua dele, a não ser que passe a ser da equipe.
          const owner = shared ? { therapist: null } : {};
          void run(() => save.mutateAsync({ id: item?.id, data: { ...data, name: form.name.trim(), ...owner } }), nameError(form.name));
        }}
      >
        <Field label="Nome" required error={errors.name}>
          {(props) => <input {...props} autoFocus maxLength={120} placeholder="Consultório 1" className={fieldControlClass} value={form.name} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="Localização" optional error={errors.location}>
          {(props) => <input {...props} maxLength={255} placeholder="2º andar" className={fieldControlClass} value={form.location} onChange={(e) => set("location", e.target.value)} />}
        </Field>
        <ColorPicker value={form.color} onChange={(value) => set("color", value)} />
        <SwitchRow checked={form.is_virtual} onChange={(value) => set("is_virtual", value)} title="Sala virtual" description="Para sessões online. Não gera conflito de sala." />
        {item && item.therapist !== null ? (
          <SwitchRow checked={form.shared} onChange={(value) => set("shared", value)} title="Usar em toda a equipe" description={`Hoje só ${item.therapist_name} usa esta sala.`} />
        ) : null}
        <EditorActions saving={save.isPending} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ── Categorias de despesa ────────────────────────────────────────────────── */

export function ExpenseCategoriesSection() {
  const { activeMembership } = useOrganization();
  const query = useCatalog("categories");
  const { save, remove } = useCatalogMutations("categories");
  return (
    <CatalogList<ExpenseCategory>
      title="Categorias de despesa"
      description="Organizam o que sai do caixa em Contas a pagar."
      addLabel="Nova categoria"
      icon={<Tags />}
      emptyTitle="Nenhuma categoria ativa"
      emptyDescription="Crie categorias para separar as despesas."
      query={query}
      canManage={canManageSection(activeMembership, "expense_categories")}
      leading={(item) => (
        <Swatch color={item.color}>
          <Tags className="size-[18px]" />
        </Swatch>
      )}
      details={(item) => [item.description, item.is_system ? "padrão do Elo" : null].filter(Boolean).join(" · ") || "sem descrição"}
      onRemove={(id) => remove.mutateAsync(id)}
      onReactivate={(item) => save.mutateAsync({ id: item.id, data: { is_active: true } })}
      editor={(item, close) => <CategoryEditor item={item} onClose={close} />}
    />
  );
}

function CategoryEditor({ item, onClose }: { item?: ExpenseCategory; onClose: () => void }) {
  const { save } = useCatalogMutations("categories");
  const { errors, run } = useEditorSave(onClose, "Categoria salva.");
  const [name, setName] = React.useState(item?.name ?? "");
  const [description, setDescription] = React.useState(item?.description ?? "");
  const [color, setColor] = React.useState(item?.color ?? "#64748B");
  return (
    <Modal isOpen onClose={onClose} title={item ? "Editar categoria" : "Nova categoria"}>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => save.mutateAsync({ id: item?.id, data: { name: name.trim(), description: description.trim(), color } }), nameError(name));
        }}
      >
        <Field label="Nome" required error={errors.name}>
          {(props) => <input {...props} autoFocus maxLength={80} placeholder="Cursos" className={fieldControlClass} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Descrição" optional error={errors.description}>
          {(props) => <input {...props} maxLength={160} className={fieldControlClass} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <ColorPicker value={color} onChange={setColor} />
        <EditorActions saving={save.isPending} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ── Fornecedores ─────────────────────────────────────────────────────────── */

export function SuppliersSection() {
  const { activeMembership } = useOrganization();
  const query = useCatalog("suppliers");
  const { save, remove } = useCatalogMutations("suppliers");
  return (
    <CatalogList<Supplier>
      title="Fornecedores"
      description="Quem a clínica paga. Os dados bancários ficam criptografados."
      addLabel="Novo fornecedor"
      icon={<Truck />}
      emptyTitle="Nenhum fornecedor"
      emptyDescription="Cadastre quem você paga com frequência e escolha na hora de lançar a despesa."
      query={query}
      canManage={canManageSection(activeMembership, "suppliers")}
      leading={() => (
        <Badge>
          <Truck className="size-[18px]" />
        </Badge>
      )}
      details={(item) =>
        [item.document, item.category_name, item.has_bank ? "dados bancários preenchidos" : null].filter(Boolean).join(" · ") || "sem detalhes"
      }
      onRemove={(id) => remove.mutateAsync(id)}
      onReactivate={(item) => save.mutateAsync({ id: item.id, data: { is_active: true } })}
      editor={(item, close) => <SupplierEditor item={item} onClose={close} />}
    />
  );
}

function SupplierEditor({ item, onClose }: { item?: Supplier; onClose: () => void }) {
  const { activeMembership } = useOrganization();
  const withBank = canManageSection(activeMembership, "bank");
  const categories = useCatalog("categories");
  const { save } = useCatalogMutations("suppliers");
  // Fornecedor novo: depois de salvar os dados, a janela segue para o banco.
  const [created, setCreated] = React.useState<Supplier>();
  const [tab, setTab] = React.useState<"dados" | "banco">("dados");
  const supplier = item ?? created;
  const [form, setForm] = React.useState({
    name: item?.name ?? "",
    document: item?.document ? maskCpfCnpj(item.document) : "",
    email: item?.email ?? "",
    phone: item?.phone ? maskPhone(item.phone) : "",
    contact_name: item?.contact_name ?? "",
    notes: item?.notes ?? "",
    category: item?.category ? String(item.category) : "",
  });
  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const { errors, run } = useEditorSave(() => {
    if (item || !withBank) onClose();
  }, "Fornecedor salvo.");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const local = nameError(form.name);
    if (form.document && !isValidCpfOrCnpj(form.document)) local.document = "CPF ou CNPJ inválido.";
    if (form.email && !isValidEmail(form.email)) local.email = "E-mail inválido.";
    if (form.phone && !isValidPhone(form.phone)) local.phone = "Use DDD e número.";
    void run(async () => {
      const saved = await save.mutateAsync({
        id: supplier?.id,
        data: { ...form, name: form.name.trim(), category: form.category ? Number(form.category) : null },
      });
      if (!item && withBank) {
        setCreated(saved);
        setTab("banco");
      }
    }, local);
  }

  return (
    <Modal isOpen onClose={onClose} title={item ? "Editar fornecedor" : "Novo fornecedor"} className="max-w-2xl">
      {supplier && withBank ? (
        <div role="tablist" aria-label="Fornecedor" className="mb-5 inline-flex rounded-full border border-border p-1">
          {(["dados", "banco"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={
                tab === id
                  ? "rounded-full bg-secondary px-4 py-1.5 text-sm font-medium text-foreground"
                  : "rounded-full px-4 py-1.5 text-sm text-muted-foreground hover:text-foreground"
              }
            >
              {id === "dados" ? "Dados" : "Banco e PIX"}
            </button>
          ))}
        </div>
      ) : null}
      {tab === "banco" && supplier ? (
        <SupplierBank supplierId={supplier.id} onClose={onClose} />
      ) : (
        <form noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <Field label="Nome" required error={errors.name} className="sm:col-span-2">
            {(props) => <input {...props} autoFocus maxLength={160} className={fieldControlClass} value={form.name} onChange={(e) => set("name", e.target.value)} />}
          </Field>
          <Field label="CPF ou CNPJ" optional error={errors.document}>
            {(props) => <input {...props} inputMode="numeric" className={fieldControlClass} value={form.document} onChange={(e) => set("document", maskCpfCnpj(e.target.value))} />}
          </Field>
          <Field label="Categoria habitual" optional error={errors.category}>
            {(props) => (
              <select {...props} className={fieldSelectClass} value={form.category} onChange={(e) => set("category", e.target.value)}>
                <option value="">Nenhuma</option>
                {(categories.data ?? [])
                  .filter((category) => category.is_active || String(category.id) === form.category)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
          <Field label="Contato" optional>
            {(props) => <input {...props} maxLength={120} placeholder="Nome de quem atende" className={fieldControlClass} value={form.contact_name} onChange={(e) => set("contact_name", e.target.value)} />}
          </Field>
          <Field label="Telefone" optional error={errors.phone}>
            {(props) => <input {...props} type="tel" className={fieldControlClass} value={form.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} />}
          </Field>
          <Field label="E-mail" optional error={errors.email} className="sm:col-span-2">
            {(props) => <input {...props} type="email" className={fieldControlClass} value={form.email} onChange={(e) => set("email", e.target.value)} />}
          </Field>
          <Field label="Observações" optional className="sm:col-span-2">
            {(props) => <textarea {...props} rows={2} maxLength={500} className={fieldTextareaClass} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
          </Field>
          <div className="sm:col-span-2">
            <EditorActions saving={save.isPending} onClose={onClose} label={supplier ? "Salvar" : "Salvar e informar banco"} />
          </div>
        </form>
      )}
    </Modal>
  );
}

function SupplierBank({ supplierId, onClose }: { supplierId: number; onClose: () => void }) {
  const query = useSupplierBank(supplierId, true);
  const update = useUpdateSupplierBank(supplierId);
  const { form, update: set } = useFormState<PaymentDetails>(query.data);
  const { errors, run } = useEditorSave(onClose, "Dados bancários salvos.");
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !form) return <SectionError message="Não foi possível carregar os dados bancários." onRetry={() => void query.refetch()} />;
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => update.mutateAsync(form), validateBank(form));
      }}
    >
      <BankFields form={form} set={set} errors={errors} instructionsLabel="Observações de pagamento" />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Agora não
        </Button>
        <Button type="submit" isLoading={update.isPending}>
          Salvar banco
        </Button>
      </div>
    </form>
  );
}
