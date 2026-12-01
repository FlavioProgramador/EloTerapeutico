import logging
import time

from django.core.management.base import BaseCommand
from django.db import OperationalError, close_old_connections

from apps.communications.services import process_due_communications
from apps.communications.services.scheduled_operations import schedule_operational_automations
from apps.communications.services.system_notifications import run_scheduled_system_notifications
from apps.finances.services.online_payments import reconcile_open_payments, reconcile_reversals
from apps.finances.services.payouts import generate_automatic_drafts
from apps.finances.services.recurring_billing import bill_due_subscriptions
from apps.scheduling.services.calendar_sync import import_all as import_all_calendars

from .schedule_communication_automations import format_counters

logger = logging.getLogger(__name__)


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
        # Os pagamentos seguem o agendador: sem --automations-every, ficam a cargo do Celery beat.
        payments_every = 60 if automations_every else 0
        last_payments_run = None
        reversals_every = 6 * 60 * 60 if automations_every else 0
        last_reversals_run = None
        calendars_every = 30 * 60 if automations_every else 0
        last_calendars_run = None
        while True:
            now = time.monotonic()
            if automations_every and (
                last_automation_run is None
                or now - last_automation_run >= automations_every
            ):
                counters = schedule_operational_automations()
                self.stdout.write(self.style.SUCCESS(format_counters(counters)))
                # Avisos do sino (cobranças vencidas, fim do teste); não duplica.
                # Mensalidades: cobrança do mês e link de pagamento (idempotente).
                billed = bill_due_subscriptions()
                if billed:
                    self.stdout.write(f"Mensalidades cobradas: {billed}.")
                # Repasses: só rascunhos, e só de quem ligou a rotina (idempotente).
                drafts = generate_automatic_drafts()
                if drafts:
                    self.stdout.write(f"Rascunhos de repasse: {drafts}.")
                notices = run_scheduled_system_notifications()
                self.stdout.write(
                    f"Avisos do sistema: {notices['overdue_charges']} cobrança(s) vencida(s), "
                    f"{notices['trials_ending']} teste(s) perto do fim."
                )
                last_automation_run = now
            if payments_every and (last_payments_run is None or now - last_payments_run >= payments_every):
                # Sem Celery beat: confere os pagamentos online em aberto (caso o webhook não chegue).
                try:
                    checked = reconcile_open_payments()
                except OperationalError:
                    close_old_connections()
                    checked = 0
                if checked:
                    self.stdout.write(f"Pagamentos online conferidos: {checked} cobrança(s).")
                last_payments_run = now
            if reversals_every and (last_reversals_run is None or now - last_reversals_run >= reversals_every):
                # Estornos e contestações feitos no Mercado Pago depois da baixa.
                try:
                    reviewed = reconcile_reversals()
                except OperationalError:
                    close_old_connections()
                    reviewed = 0
                if reviewed:
                    self.stdout.write(f"Estornos conferidos: {reviewed} pagamento(s).")
                last_reversals_run = now
            if calendars_every and (last_calendars_run is None or now - last_calendars_run >= calendars_every):
                # Horários ocupados das agendas pessoais conectadas (links iCal).
                try:
                    imported = import_all_calendars()
                except OperationalError:
                    close_old_connections()
                    imported = 0
                if imported:
                    self.stdout.write(f"Agendas externas atualizadas: {imported}.")
                last_calendars_run = now
            try:
                result = process_due_communications(batch_size=options["batch_size"])
            except OperationalError as exc:
                # Banco ocupado ou conexão perdida: o lote volta para a fila e o
                # processador segue vivo na próxima rodada.
                logger.warning("communications_worker_db_busy", extra={"error_type": exc.__class__.__name__})
                close_old_connections()
                if options["once"]:
                    raise
                time.sleep(max(options["sleep"], 1))
                continue
            if result["claimed"] or result["failed"]:
                self.stdout.write(
                    self.style.SUCCESS(
                        f"Reivindicadas={result['claimed']} processadas={result['processed']} falhas={result['failed']}"
                    )
                )
            if options["once"]:
                break
            time.sleep(max(options["sleep"], 1))
