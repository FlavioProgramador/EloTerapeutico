from django.core.management.base import BaseCommand

from apps.communications.services.system_notifications import (
    run_scheduled_system_notifications,
)


class Command(BaseCommand):
    help = (
        "Gera os avisos diários do sistema (cobranças vencidas e fim do teste). "
        "É idempotente: rodar de novo não duplica notificações."
    )

    def handle(self, *args, **options):
        result = run_scheduled_system_notifications()
        self.stdout.write(
            self.style.SUCCESS(
                "Avisos em dia: "
                f"{result['overdue_charges']} cobrança(s) vencida(s) e "
                f"{result['trials_ending']} teste(s) perto do fim."
            )
        )
