"""Rotina da agenda: desfecho das sessões passadas, horários livres e bloqueios."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta

from django.utils import timezone

from apps.organizations.permissions import is_limited

from ..context import WEEKDAYS
from .base import MAX_ROWS, ToolContext, ToolError, _propose
from .parsing import _aware, _date, _time, _when, fold
from .scope import _appointment, _appointments, _patient

MAX_OUTCOMES = 30
MAX_SEARCH_DAYS = 14
MAX_BLOCK_DAYS = 60
MAX_WAITING = 20
OUTCOMES = {"realizada": "completed", "falta": "missed"}
BLOCK_REASONS = {
    "ferias": "vacation",
    "almoco": "lunch",
    "reuniao": "meeting",
    "atendimento_externo": "external",
    "compromisso": "appointment",
    "outro": "other",
}


# --- desfecho das sessões passadas -------------------------------------------


def _awaiting_outcome(ctx: ToolContext):
    """O mesmo recorte do painel "sessões sem desfecho" da agenda."""

    from apps.scheduling.selectors.appointments import appointments_awaiting_outcome

    return appointments_awaiting_outcome(_appointments(ctx), now=timezone.now())


def sessoes_sem_desfecho(ctx: ToolContext, args: dict) -> str:
    queryset = _awaiting_outcome(ctx)
    total = queryset.count()
    if not total:
        return "Nenhuma sessão passada sem registro nos últimos 30 dias."
    rows = [
        f"- id {item.pk} · {_when(item.start_time)} · {ctx.tokens.token(item.patient_id)}"
        for item in queryset[:MAX_ROWS]
    ]
    more = f"\n- … e mais {total - len(rows)}." if total > len(rows) else ""
    return f"Sessões passadas sem realizada nem falta (últimos 30 dias): {total}\n" + "\n".join(rows) + more


def _outcome(value) -> str | None:
    return OUTCOMES.get(fold(str(value or "")).strip())


def propor_desfecho_sessoes(ctx: ToolContext, args: dict) -> str:
    """Um cartão com todas as sessões; quem não teve o desfecho dito fica em aberto para a pessoa marcar."""

    awaiting = _awaiting_outcome(ctx)
    default = _outcome(args.get("todas_como"))
    raw = args.get("sessoes")
    chosen: list[tuple] = []
    if isinstance(raw, list) and raw:
        seen: set[int] = set()
        for item in raw[:MAX_OUTCOMES]:
            item = item if isinstance(item, dict) else {"sessao_id": item}
            session = _appointment(ctx, item.get("sessao_id"))
            if session.pk in seen:
                continue
            seen.add(session.pk)
            if not awaiting.filter(pk=session.pk).exists():
                raise ToolError(
                    f"A sessão {session.pk} já tem desfecho, ainda não terminou ou é antiga demais. Use sessoes_sem_desfecho."
                )
            chosen.append((session, _outcome(item.get("como")) or default))
    else:
        chosen = [(session, default) for session in awaiting[:MAX_OUTCOMES]]
    if not chosen:
        raise ToolError("Não há sessão passada sem registro.")

    return _propose(
        ctx,
        kind="desfecho",
        title="Registrar como foram as sessões",
        summary=[
            "Marque cada sessão. As que ficarem em branco não mudam.",
            "Sessão realizada gera a cobrança, se ainda não houver; falta segue a sua política.",
            "Atenção: depois de registrado, não dá para voltar atrás.",
        ],
        payload={
            "sessions": [
                {
                    "id": session.pk,
                    "label": f"{ctx.tokens.token(session.patient_id)}, {_when(session.start_time)}",
                    "outcome": outcome,
                }
                for session, outcome in chosen
            ]
        },
    )


# --- horários livres e lista de espera ----------------------------------------


def _professional(ctx: ToolContext, name):
    """Quem atende: a própria pessoa ou, para quem vê a clínica toda, alguém pelo nome."""

    from apps.scheduling.selectors.users import clinic_professionals

    wanted = fold(str(name or "")).strip()
    if is_limited(ctx.membership, "scheduling"):
        return ctx.user
    team = clinic_professionals(ctx.organization)
    if not wanted:
        if team.filter(pk=ctx.user.pk).exists():
            return ctx.user
        raise ToolError("Pergunte de qual profissional é a agenda.")
    found = [person for person in team if wanted in fold(person.full_name)]
    if len(found) != 1:
        # Sem listar a equipe: os nomes iriam para o provedor de IA.
        raise ToolError("Não achei um único profissional com esse nome. Pergunte o nome completo.")
    return found[0]


def _search_days(args: dict) -> list[date]:
    today = timezone.localdate()
    start = max(_date(args.get("de"), "a data inicial", default=today), today)
    end = _date(args.get("ate"), "a data final", default=start + timedelta(days=6))
    if end < start:
        raise ToolError("O período já passou ou está invertido.")
    if (end - start).days >= MAX_SEARCH_DAYS:
        raise ToolError(f"Procure em até {MAX_SEARCH_DAYS} dias por vez.")
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]


def horarios_livres(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.selectors import available_slots

    days = _search_days(args)
    therapist = _professional(ctx, args.get("profissional"))
    patient = _patient(ctx, args.get("paciente"), required=False)
    try:
        minutes = int(args.get("duracao_minutos") or getattr(therapist, "default_session_duration", 0) or 50)
    except (TypeError, ValueError):
        minutes = 50
    minutes = max(15, min(240, minutes))

    starts: list[datetime] = []
    rows = []
    for day in days:
        slots = available_slots(
            therapist=therapist,
            target_date=day,
            duration=minutes,
            patient_id=patient.pk if patient else None,
            organization=ctx.organization,
        )
        if slots:
            starts += [datetime.fromisoformat(slot["start_datetime"]) for slot in slots]
            rows.append(f"- {WEEKDAYS[day.weekday()]} {day:%d/%m/%Y} (AAAA-MM-DD {day}): {', '.join(s['start'] for s in slots)}")
    period = f"de {days[0]:%d/%m/%Y} a {days[-1]:%d/%m/%Y}, sessões de {minutes} min"
    if not rows:
        return f"Nenhum horário livre {period}."
    return f"Horários livres {period}:\n" + "\n".join(rows) + _waiting_matches(ctx, therapist, starts)


def _waiting_matches(ctx: ToolContext, therapist, starts: list[datetime]) -> str:
    """Quem espera e combina com os horários, na ordem de chegada. Observações da lista não saem."""

    from apps.scheduling.models import WaitlistEntry
    from apps.scheduling.services.waitlist import entries_visible_to, entry_fits

    entries = entries_visible_to(organization=ctx.organization, membership=ctx.membership, user=ctx.user).filter(
        status=WaitlistEntry.Status.WAITING
    )
    rows = []
    for entry in entries[:MAX_WAITING]:
        fits = [
            start for start in starts if entry_fits(entry, start=start, therapist_id=therapist.pk, modality="")
        ][:3]
        if fits:
            modality = f", só {entry.get_modality_display().lower()}" if entry.modality else ""
            rows.append(f"- {ctx.tokens.token(entry.patient_id)}{modality}: {'; '.join(_when(start) for start in fits)}")
    if not rows:
        return "\nNinguém da lista de espera combina com esses horários."
    return "\nNa lista de espera, por ordem de chegada, combinam:\n" + "\n".join(rows)


# --- bloqueio da agenda -------------------------------------------------------


def _block_interval(args: dict) -> tuple[datetime, datetime, str]:
    first = _date(args.get("de"), "o primeiro dia")
    last = _date(args.get("ate"), "o último dia", default=first)
    if last < first:
        raise ToolError("O último dia vem antes do primeiro.")
    if (last - first).days >= MAX_BLOCK_DAYS:
        raise ToolError(f"Bloqueie até {MAX_BLOCK_DAYS} dias por vez.")
    if not args.get("hora_inicio") and not args.get("hora_fim"):
        start, end = _aware(first), _aware(last, time(23, 59))
        period = f"{WEEKDAYS[first.weekday()]} {first:%d/%m/%Y}"
        if last != first:
            period += f" a {WEEKDAYS[last.weekday()]} {last:%d/%m/%Y}"
        return start, end, f"{period}, dia inteiro"
    if last != first:
        raise ToolError("Com horário, bloqueie um dia por vez. Para vários dias, bloqueie o dia inteiro.")
    if not (args.get("hora_inicio") and args.get("hora_fim")):
        raise ToolError("Informe a hora de início e a de fim.")
    start, end = _aware(first, _time(args["hora_inicio"])), _aware(first, _time(args["hora_fim"]))
    if end <= start:
        raise ToolError("A hora de fim precisa ser depois da de início.")
    return start, end, f"{_when(start)} até {timezone.localtime(end):%H:%M}"


def propor_bloqueio(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment, ScheduleBlock

    start, end, period = _block_interval(args)
    if end <= timezone.now():
        raise ToolError("Esse período já passou. Confirme as datas.")
    therapist = _professional(ctx, args.get("profissional"))
    if ScheduleBlock.objects.filter(
        organization=ctx.organization, therapist=therapist, is_active=True, start_time__lt=end, end_time__gt=start
    ).exists():
        raise ToolError("Já existe um bloqueio nesse intervalo.")
    reason = BLOCK_REASONS.get(fold(str(args.get("motivo") or "")).strip().replace(" ", "_"), "other")
    affected = (
        Appointment.active_queryset()
        .filter(organization=ctx.organization, therapist=therapist, start_time__lt=end, end_time__gt=start)
        .order_by("start_time")
    )
    total = affected.count()
    summary = [f"Quando: {period}", f"Motivo: {ScheduleBlock.Reason(reason).label}"]
    if therapist.pk != ctx.user.pk:
        summary.append("Agenda: a do profissional que você indicou")
    if total:
        listed = "; ".join(f"{ctx.tokens.token(item.patient_id)}, {_when(item.start_time)}" for item in affected[:8])
        extra = f"; e mais {total - 8}" if total > 8 else ""
        word = "sessão marcada continua" if total == 1 else "sessões marcadas continuam"
        summary.append(f"Atenção: {total} {word} na agenda até você remarcar: {listed}{extra}.")
    result = _propose(
        ctx,
        kind="bloquear",
        title="Bloquear a agenda",
        summary=summary,
        payload={
            "therapist": therapist.pk,
            "start_time": start.isoformat(),
            "end_time": end.isoformat(),
            "reason": reason,
            # Só confirma o conflito que o cartão mostrou; se surgir outro depois, a rota recusa.
            "confirm_conflicts": bool(total),
        },
    )
    if total:
        result += f" Avise que {total} sessão(ões) já marcada(s) não mudam sozinhas e ofereça ajuda para remarcar."
    return result
