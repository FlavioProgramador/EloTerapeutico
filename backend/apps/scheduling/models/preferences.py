from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class AgendaPreferences(models.Model):
    """Preferências visuais da Agenda, guardadas por usuário.

    Só conforto de leitura: nenhum campo aqui altera regras de agendamento.
    Expediente, duração, intervalo e antecedência continuam em ``WorkingHours``
    e ``PracticeSettings``.
    """

    class View(models.TextChoices):
        DAY = "day", "Dia"
        WEEK = "week", "Semana"
        MONTH = "month", "Mês"

    class WeekStart(models.IntegerChoices):
        SUNDAY = 0, "Domingo"
        MONDAY = 1, "Segunda-feira"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="agenda_preferences",
    )
    default_view = models.CharField(max_length=10, choices=View.choices, default=View.MONTH)
    week_starts_on = models.PositiveSmallIntegerField(choices=WeekStart.choices, default=WeekStart.SUNDAY)
    day_start_hour = models.PositiveSmallIntegerField(default=7)
    day_end_hour = models.PositiveSmallIntegerField(default=21)
    show_cancelled = models.BooleanField(default=True)
    hide_past = models.BooleanField(default=False)
    compact = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Preferências da agenda"
        verbose_name_plural = "Preferências da agenda"
        constraints = [
            models.CheckConstraint(
                condition=models.Q(day_end_hour__gt=models.F("day_start_hour")) & models.Q(day_end_hour__lte=24),
                name="agenda_prefs_hours_range",
            )
        ]

    def __str__(self) -> str:
        return f"Preferências da agenda do usuário {self.user_id}"

    def clean(self):
        super().clean()
        if self.day_end_hour <= self.day_start_hour or self.day_end_hour > 24:
            raise ValidationError({"day_end_hour": "O fim da faixa deve ser depois do início."})
