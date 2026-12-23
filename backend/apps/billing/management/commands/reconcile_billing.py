from django.core.management.base import BaseCommand

from apps.billing.services.orders import get_gateway
from apps.billing.services.reconciliation import reconcile_lifecycle, sync_orders


class Command(BaseCommand):
    help = "Reconcilia assinaturas, parcelamentos e períodos de acesso com o gateway."

    def add_arguments(self, parser):
        parser.add_argument("--order", dest="order_public_id", help="UUID público de uma contratação específica.")

    def handle(self, *args, **options):
        gateway = get_gateway()
        order_public_id = options.get("order_public_id")
        synchronized, sync_failures = sync_orders(gateway=gateway, order_public_id=order_public_id)
        result = reconcile_lifecycle(gateway=gateway, order_public_id=order_public_id)
        failed = sync_failures + result.failed
        if failed:
            self.stderr.write(f"{failed} operações falharam; os identificadores estão nos logs.")
        self.stdout.write(
            self.style.SUCCESS(
                f"Reconciliação concluída: {synchronized} contratos, {failed} falhas, "
                f"{result.suspended} suspensões, {result.canceled} cancelamentos efetivados e "
                f"{result.previous_canceled} recorrências anteriores encerradas."
            )
        )
