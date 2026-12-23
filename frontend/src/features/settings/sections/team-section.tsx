"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MailPlus, RefreshCw, Trash2, UserX, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useOrganization } from "@/contexts/organization";
import { EmailVerificationNotice } from "@/features/auth/components/email-verification-banner";
import { can } from "@/features/organizations/capabilities";
import { membershipRoleLabels, type MembershipRole, type OrganizationMembership } from "@/features/organizations/types";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";
import { isValidEmail } from "@/lib/masks";

import { Field, ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { fieldErrorsFrom } from "../field-errors";
import { settingsService } from "../settings.service";
import type { TeamInvitation } from "../types";
import { settingsKeys } from "../use-settings";
import { TeamSecurityCard } from "./team-security-card";

const ASSIGNABLE_ROLES: MembershipRole[] = ["admin", "therapist", "receptionist", "finance", "viewer"];

const ROLE_HINTS: Record<MembershipRole, string> = {
  owner: "Acesso total, inclusive assinatura e transferência.",
  admin: "Gerencia equipe e configurações; não vê prontuário sigiloso.",
  therapist: "Pacientes, agenda, prontuários e o próprio financeiro.",
  receptionist: "Pacientes, agenda e comunicação. Sem prontuário e sem financeiro.",
  finance: "Financeiro e relatórios. Sem prontuário.",
  viewer: "Apenas consulta, sem alterar nada.",
};

const INVITE_STATUS: Record<TeamInvitation["status"], { label: string; tone: string }> = {
  pending: { label: "Aguardando aceite", tone: "bg-warning-soft text-warning" },
  accepted: { label: "Aceito", tone: "bg-success-soft text-success" },
  revoked: { label: "Revogado", tone: "bg-secondary text-muted-foreground" },
  expired: { label: "Expirado", tone: "bg-secondary text-muted-foreground" },
};

const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function TeamSection() {
  const { activeOrganization, activeMembership } = useOrganization();
  const organizationId = activeOrganization?.id;
  const canManage = Boolean(activeMembership && can(activeMembership, "organization.manage_members"));
  const isOwner = activeMembership?.role === "owner";
  const client = useQueryClient();
  const confirm = useConfirm();

  const members = useQuery({
    queryKey: settingsKeys.members(organizationId),
    queryFn: () => settingsService.members(organizationId as string),
    enabled: Boolean(organizationId && canManage),
  });
  const invitations = useQuery({
    queryKey: settingsKeys.invitations(organizationId),
    queryFn: () => settingsService.invitations(organizationId as string),
    enabled: Boolean(organizationId && canManage),
  });
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: settingsKeys.members(organizationId) }),
      client.invalidateQueries({ queryKey: settingsKeys.invitations(organizationId) }),
    ]);

  const changeRole = useMutation({
    mutationFn: ({ member, role }: { member: OrganizationMembership; role: MembershipRole }) =>
      settingsService.updateMember(organizationId as string, member.id, role),
    onSuccess: async (_, { member, role }) => {
      toast.success(`${member.user_name} agora é ${membershipRoleLabels[role].toLowerCase()}.`);
      await refresh();
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível alterar o papel.")),
  });
  const removeMember = useMutation({
    mutationFn: (member: OrganizationMembership) => settingsService.removeMember(organizationId as string, member.id),
    onSuccess: async (_, member) => {
      toast.success(`${member.user_name} saiu da equipe.`);
      await refresh();
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível remover o membro.")),
  });
  const invitationAction = useMutation({
    mutationFn: ({ invitation, action }: { invitation: TeamInvitation; action: "resend" | "revoke" }) =>
      settingsService.invitationAction(organizationId as string, invitation.id, action),
    onSuccess: async (_, { action }) => {
      toast.success(action === "resend" ? "Convite reenviado." : "Convite revogado.");
      await refresh();
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível concluir a ação no convite.")),
  });

  if (!organizationId) {
    return <SectionError message="Nenhuma organização ativa. Escolha uma no seletor do topo." />;
  }
  if (!canManage) {
    return (
      <SettingsCard title="Equipe" description="Quem trabalha com você neste consultório.">
        <ReadOnlyNotice>Somente proprietários e administradores gerenciam a equipe.</ReadOnlyNotice>
      </SettingsCard>
    );
  }

  async function onRoleChange(member: OrganizationMembership, role: MembershipRole) {
    if (role === member.role) return;
    const ok = await confirm({
      title: `Mudar o papel de ${member.user_name}?`,
      description: `De ${membershipRoleLabels[member.role]} para ${membershipRoleLabels[role]}. ${ROLE_HINTS[role]}`,
      confirmLabel: "Mudar papel",
    });
    if (ok) changeRole.mutate({ member, role });
  }

  async function onRemove(member: OrganizationMembership) {
    const ok = await confirm({
      title: `Remover ${member.user_name} da equipe?`,
      description: "A pessoa perde o acesso a este consultório na hora. Pacientes e registros que ela criou continuam aqui.",
      confirmLabel: "Remover da equipe",
      tone: "danger",
    });
    if (ok) removeMember.mutate(member);
  }

  async function onRevoke(invitation: TeamInvitation) {
    const ok = await confirm({
      title: "Revogar o convite?",
      description: `O link enviado para ${invitation.email} deixa de funcionar.`,
      confirmLabel: "Revogar convite",
      tone: "danger",
    });
    if (ok) invitationAction.mutate({ invitation, action: "revoke" });
  }

  const pending = (invitations.data ?? []).filter((item) => item.status === "pending");
  const history = (invitations.data ?? []).filter((item) => item.status !== "pending").slice(0, 5);

  return (
    <div className="space-y-5">
      <InviteCard organizationId={organizationId} isOwner={isOwner} onInvited={refresh} />

      <SettingsCard
        title="Membros"
        description="Cada papel libera só o que a pessoa precisa. A recepção, por exemplo, não vê prontuários nem o financeiro."
      >
        {members.isLoading ? (
          <SectionSkeleton />
        ) : members.isError ? (
          <SectionError message="Não foi possível carregar a equipe." onRetry={() => void members.refetch()} />
        ) : (members.data ?? []).length === 0 ? (
          <EmptyLine icon={<Users className="size-5" />} text="Só você por aqui. Convide alguém acima." />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {members.data?.map((member) => {
              const isSelf = member.id === activeMembership?.id;
              const locked = isSelf || (member.role === "owner" && !isOwner);
              return (
                <li key={member.id} className="grid items-center gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_13rem_2.5rem]">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {member.user_name}
                      {isSelf ? <span className="ml-2 text-xs font-normal text-muted-foreground">(você)</span> : null}
                      {member.status === "suspended" ? (
                        <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">Suspenso</span>
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{member.user_email}</p>
                  </div>
                  <select
                    aria-label={`Papel de ${member.user_name}`}
                    className={fieldSelectClass}
                    value={member.role}
                    disabled={locked || changeRole.isPending}
                    title={locked ? (isSelf ? "Você não pode mudar o próprio papel." : "Só um proprietário altera outro proprietário.") : undefined}
                    onChange={(event) => void onRoleChange(member, event.target.value as MembershipRole)}
                  >
                    {(isOwner || member.role === "owner" ? (["owner", ...ASSIGNABLE_ROLES] as MembershipRole[]) : ASSIGNABLE_ROLES).map((role) => (
                      <option key={role} value={role}>
                        {membershipRoleLabels[role]}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-danger"
                    disabled={locked || removeMember.isPending}
                    aria-label={`Remover ${member.user_name} da equipe`}
                    title={locked ? undefined : "Remover da equipe"}
                    onClick={() => void onRemove(member)}
                  >
                    <UserX className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </SettingsCard>

      <SettingsCard title="Convites" description="Convites valem por 7 dias. Quem recebe cria a conta ou entra com o mesmo e-mail.">
        {invitations.isLoading ? (
          <SectionSkeleton />
        ) : invitations.isError ? (
          <SectionError message="Não foi possível carregar os convites." onRetry={() => void invitations.refetch()} />
        ) : pending.length === 0 && history.length === 0 ? (
          <EmptyLine icon={<MailPlus className="size-5" />} text="Nenhum convite enviado." />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {[...pending, ...history].map((invitation) => {
              const status = INVITE_STATUS[invitation.status];
              return (
                <li key={invitation.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{invitation.email}</p>
                    <p className="text-xs text-muted-foreground">
                      {membershipRoleLabels[invitation.role]} · enviado em {dateFormat.format(new Date(invitation.created_at))}
                      {invitation.status === "pending" ? ` · vence em ${dateFormat.format(new Date(invitation.expires_at))}` : ""}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${status.tone}`}>{status.label}</span>
                  {invitation.status === "pending" ? (
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                        disabled={invitationAction.isPending}
                        onClick={() => invitationAction.mutate({ invitation, action: "resend" })}
                      >
                        Reenviar
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-danger"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        disabled={invitationAction.isPending}
                        onClick={() => void onRevoke(invitation)}
                      >
                        Revogar
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </SettingsCard>

      {can(activeMembership, "organization.manage_settings") ? <TeamSecurityCard organizationId={organizationId} /> : null}
    </div>
  );
}

function EmptyLine({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <p className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
      <span className="text-muted-foreground/70" aria-hidden="true">
        {icon}
      </span>
      {text}
    </p>
  );
}

function InviteCard({ organizationId, isOwner, onInvited }: { organizationId: string; isOwner: boolean; onInvited: () => Promise<unknown> }) {
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<MembershipRole>("therapist");
  const [error, setError] = React.useState<string | undefined>();
  const invite = useMutation({
    mutationFn: () => settingsService.invite(organizationId, { email: email.trim().toLowerCase(), role }),
    onSuccess: async () => {
      toast.success(`Convite enviado para ${email.trim()}.`);
      setEmail("");
      setError(undefined);
      await onInvited();
    },
    onError: (caught) => {
      const fields = fieldErrorsFrom(caught);
      setError(fields.email ?? fields.role);
      toast.error(getPublicErrorMessage(caught, "Não foi possível enviar o convite."));
    },
  });
  const roles = isOwner ? (["owner", ...ASSIGNABLE_ROLES] as MembershipRole[]) : ASSIGNABLE_ROLES;

  return (
    <SettingsCard title="Convidar para a equipe" description="A pessoa recebe um e-mail com o link de acesso.">
      <EmailVerificationNotice>Confirme seu e-mail para enviar convites.</EmailVerificationNotice>
      <form
        className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-start"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isValidEmail(email)) {
            setError("Informe um e-mail válido.");
            return;
          }
          setError(undefined);
          invite.mutate();
        }}
        noValidate
      >
        <Field label="E-mail" required error={error}>
          {(props) => (
            <input
              {...props}
              type="email"
              autoComplete="off"
              placeholder="profissional@exemplo.com"
              className={fieldControlClass}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <Field label="Papel" hint={ROLE_HINTS[role]}>
          {(props) => (
            <select {...props} className={fieldSelectClass} value={role} onChange={(event) => setRole(event.target.value as MembershipRole)}>
              {roles.map((item) => (
                <option key={item} value={item}>
                  {membershipRoleLabels[item]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button type="submit" className="md:mt-[26px]" isLoading={invite.isPending} leftIcon={<MailPlus className="h-4 w-4" />}>
          Enviar convite
        </Button>
      </form>
    </SettingsCard>
  );
}
