from django.core.management.base import BaseCommand

from apps.billing.services.reconciliation import reconcile_subscriptions, sync_order_payments


class Command(BaseCommand):
    help = "Reconcilia assinaturas, parcelamentos e períodos de acesso com o gateway."

    def add_arguments(self, parser):
        parser.add_argument("--order", dest="order_public_id", help="UUID público de uma contratação específica.")

    def handle(self, *args, **options):
        order_public_id = options.get("order_public_id")
        synchronized, sync_failures = sync_order_payments(order_public_id=order_public_id)
        result = reconcile_subscriptions(order_public_id=order_public_id)
        if result.skipped:
            self.stderr.write("Outra reconciliação de assinaturas está em andamento; esta etapa foi pulada.")
        self.stdout.write(
            self.style.SUCCESS(
                f"Reconciliação concluída: {synchronized} contratos, {sync_failures + result.failed} falhas, "
                f"{result.suspended} suspensões, {result.canceled} cancelamentos efetivados e "
                f"{result.previous_canceled} recorrências anteriores encerradas."
            )
        )
