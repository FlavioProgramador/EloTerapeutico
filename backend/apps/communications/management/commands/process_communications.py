import time

from django.core.management.base import BaseCommand

from apps.communications.services import process_due_communications
from apps.communications.services.scheduled_operations import schedule_operational_automations

from .schedule_communication_automations import format_counters


class Command(BaseCommand):
    help = (
        "Processa comunicações agendadas ou enfileiradas usando a fila persistente "
        "do banco. Com --automations-every, também roda o agendador das automações "
        "recorrentes (útil em desenvolvimento, sem Celery beat)."
    )

    def add_arguments(self, parser):
        parser.add_argument("--batch-size", type=int, default=None)
        parser.add_argument("--once", action="store_true", help="Executa apenas um lote.")
        parser.add_argument("--sleep", type=int, default=5, help="Intervalo entre lotes em segundos.")
        parser.add_argument(
            "--automations-every",
            type=int,
            default=0,
            help="Roda o agendador de automações a cada N segundos (0 desliga).",
        )

    def handle(self, *args, **options):
        automations_every = max(options["automations_every"], 0)
        last_automation_run = None
        while True:
            now = time.monotonic()
            if automations_every and (
                last_automation_run is None
                or now - last_automation_run >= automations_every
            ):
                counters = schedule_operational_automations()
                self.stdout.write(self.style.SUCCESS(format_counters(counters)))
                last_automation_run = now
            result = process_due_communications(batch_size=options["batch_size"])
            self.stdout.write(self.style.SUCCESS(f"Reivindicadas={result['claimed']} processadas={result['processed']} falhas={result['failed']}"))
            if options["once"]:
                break
            time.sleep(max(options["sleep"], 1))
