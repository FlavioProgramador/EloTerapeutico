from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.billing.services.orders import get_gateway
from apps.billing.services.reconciliation import (
    CLOSE,
    POSTPONE,
    SUSPEND,
    PlannedAction,
    plan_lifecycle,
    reconcile_lifecycle,
    sync_orders,
)


class Command(BaseCommand):
    help = "Reconcilia assinaturas, parcelamentos e períodos de acesso com o gateway."

    def add_arguments(self, parser):
        parser.add_argument("--order", dest="order_public_id", help="UUID público de uma contratação específica.")
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Lista o que seria encerrado no Asaas e suspenso, sem gravar nem chamar o Asaas.",
        )

    def _line(self, item: PlannedAction) -> str:
        date = timezone.localtime(item.date).strftime("%d/%m/%Y %H:%M") if item.date else "-"
        return (
            f"{item.action} assinatura={item.subscription_id or '-'} "
            f"recorrência={item.gateway_subscription_id or '-'} situação={item.status or '-'} "
            f'data="{date}" plano="{item.plan or "-"}" motivo="{item.reason}"'
        )

    def _dry_run(self, order_public_id) -> None:
        planned = plan_lifecycle(order_public_id)
        for item in planned:
            self.stdout.write(self._line(item))
        totals = {action: sum(item.action == action for item in planned) for action in (CLOSE, SUSPEND, POSTPONE)}
        postponed = "adiada" if totals[POSTPONE] == 1 else "adiadas"
        self.stdout.write(
            f"Simulação: {totals[CLOSE]} a encerrar, {totals[SUSPEND]} a suspender, "
            f"{totals[POSTPONE]} {postponed}. Nada foi alterado."
        )
        self.stdout.write(
            "Na execução real, o Asaas é consultado antes de cada encerramento: "
            "quem já pagou a renovação também é adiado."
        )

    def handle(self, *args, **options):
        order_public_id = options.get("order_public_id")
        if options["dry_run"]:
            self._dry_run(order_public_id)
            return
        gateway = get_gateway()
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
