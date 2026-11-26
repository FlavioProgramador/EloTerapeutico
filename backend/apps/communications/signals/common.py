from __future__ import annotations

from apps.communications.selectors import active_automations_for_event


def capture_previous(sender, instance, fields: tuple[str, ...], attribute: str) -> None:
    if not instance.pk:
        setattr(instance, attribute, None)
        return
    previous = sender.objects.filter(pk=instance.pk).values(*fields).first()
    setattr(instance, attribute, previous)


def has_active_automation(owner, event_type: str, organization=None) -> bool:
    """Confere se há automação ativa para o evento.

    As automações pertencem à organização. Filtrar só pelo dono deixava de
    disparar as automações criadas por outra pessoa da mesma clínica.
    """

    return active_automations_for_event(
        owner,
        event_type,
        organization=organization,
    ).exists()


def appointment_reminder_version(appointment) -> str:
    """Versão estável do lembrete: muda só quando o horário muda."""

    return appointment.start_time.isoformat() if appointment.start_time else "1"
