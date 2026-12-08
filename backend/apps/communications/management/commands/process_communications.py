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


def _guarded(name: str, step, default=None):
    """Roda uma etapa periódica sem deixar um erro derrubar o processador."""

    try:
        return step()
    except OperationalError:
        close_old_connections()
    except Exception as exc:  # qualquer outra falha: registra e segue para a próxima rodada
        logger.error("communications_worker_step_failed", extra={"step": name, "error_type": exc.__class__.__name__})
        close_old_connections()
    return default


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
                counters = _guarded("automations", schedule_operational_automations)
                if counters is not None:
                    self.stdout.write(self.style.SUCCESS(format_counters(counters)))
                # Avisos do sino (cobranças vencidas, fim do teste); não duplica.
                # Mensalidades: cobrança do mês e link de pagamento (idempotente).
                billed = _guarded("subscriptions", bill_due_subscriptions, 0)
                if billed:
                    self.stdout.write(f"Mensalidades cobradas: {billed}.")
                # Repasses: só rascunhos, e só de quem ligou a rotina (idempotente).
                drafts = _guarded("payout_drafts", generate_automatic_drafts, 0)
                if drafts:
                    self.stdout.write(f"Rascunhos de repasse: {drafts}.")
                notices = _guarded("system_notifications", run_scheduled_system_notifications)
                if notices is not None:
                    self.stdout.write(
                        f"Avisos do sistema: {notices['overdue_charges']} cobrança(s) vencida(s), "
                        f"{notices['trials_ending']} teste(s) perto do fim."
                    )
                last_automation_run = now
            if payments_every and (last_payments_run is None or now - last_payments_run >= payments_every):
                # Sem Celery beat: confere os pagamentos online em aberto (caso o webhook não chegue).
                checked = _guarded("payments", reconcile_open_payments, 0)
                if checked:
                    self.stdout.write(f"Pagamentos online conferidos: {checked} cobrança(s).")
                last_payments_run = now
            if reversals_every and (last_reversals_run is None or now - last_reversals_run >= reversals_every):
                # Estornos e contestações feitos no Mercado Pago depois da baixa.
                reviewed = _guarded("reversals", reconcile_reversals, 0)
                if reviewed:
                    self.stdout.write(f"Estornos conferidos: {reviewed} pagamento(s).")
                last_reversals_run = now
            if calendars_every and (last_calendars_run is None or now - last_calendars_run >= calendars_every):
                # Horários ocupados das agendas pessoais conectadas (links iCal).
                imported = _guarded("calendars", import_all_calendars, 0)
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
            except Exception as exc:
                # Erro inesperado fora do envio de cada mensagem (que já tem a própria
                # proteção): registra e tenta de novo na próxima rodada.
                logger.error("communications_worker_batch_failed", extra={"error_type": exc.__class__.__name__})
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
