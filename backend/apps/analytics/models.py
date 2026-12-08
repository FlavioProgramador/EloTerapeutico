"""Contadores agregados das páginas públicas. Nada identifica quem visitou."""

from django.db import models


class SiteMetric(models.Model):
    """Um contador por dia, página, evento, origem e tipo de aparelho.

    Não guarda IP, navegador, cookie nem identificador de visitante: cada evento
    só soma 1 na linha da combinação. Por isso não existe "visitante único".
    """

    class Event(models.TextChoices):
        VIEW = "view", "Visita à página"
        CTA_TRIAL = "cta_trial", "Clique em começar teste"
        CTA_CHECKOUT = "cta_checkout", "Clique em assinar sem teste"
        SIGNUP = "signup", "Conta criada"

    class Device(models.TextChoices):
        MOBILE = "celular", "Celular"
        DESKTOP = "computador", "Computador"

    day = models.DateField("dia")
    path = models.CharField("página", max_length=80)
    event = models.CharField("evento", max_length=20, choices=Event.choices)
    source = models.CharField("origem", max_length=40)
    device = models.CharField("aparelho", max_length=12, choices=Device.choices)
    count = models.PositiveIntegerField("quantidade", default=0)

    class Meta:
        verbose_name = "Medição do site"
        verbose_name_plural = "Medição do site"
        ordering = ["-day", "path", "event"]
        constraints = [
            models.UniqueConstraint(
                fields=["day", "path", "event", "source", "device"],
                name="analytics_sitemetric_unique_bucket",
            )
        ]
        indexes = [models.Index(fields=["day", "event"], name="analytics_day_event_idx")]

    def __str__(self) -> str:
        return f"{self.day} {self.path} {self.event} ({self.count})"
