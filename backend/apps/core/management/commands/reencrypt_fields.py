"""Regrava os campos criptografados com a chave de gravação atual."""

from __future__ import annotations

from collections import Counter

from django.apps import apps
from django.core.management.base import BaseCommand, CommandError
from django.db import models, transaction
from django.db.models import F, TextField, Value
from django.db.models.functions import Cast

from apps.core.fields import EncryptedTextField, encrypted


def _count(amount: int, singular: str, plural: str) -> str:
    return f"{amount} {singular if amount == 1 else plural}"


class Command(BaseCommand):
    help = (
        "Regrava os campos criptografados com FIELD_ENCRYPTION_KEY_V2 (ou com a chave principal, "
        "se não houver troca em andamento). Valores ilegíveis nunca são alterados."
    )

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Só confere e conta, sem gravar.")
        parser.add_argument("--batch-size", type=int, default=200)

    def handle(self, *args, **options):
        if options["batch_size"] < 1:
            raise CommandError("--batch-size deve ser maior que zero.")
        totals: Counter[str] = Counter()
        for model in apps.get_models():
            fields = [field for field in model._meta.local_fields if isinstance(field, EncryptedTextField)]
            if fields and model._meta.managed and not model._meta.proxy:
                self._process_model(model, fields, totals, options)

        rewritten = (
            _count(totals["rewritten"], "valor a regravar", "valores a regravar")
            if options["dry_run"]
            else _count(totals["rewritten"], "valor regravado", "valores regravados")
        )
        self.stdout.write(f"{rewritten}; {totals['current']} já na chave atual.")
        if totals["lost"]:
            self.stdout.write(
                self.style.WARNING(
                    f"{_count(totals['lost'], 'valor já perdido', 'valores já perdidos')}: o aviso de dado "
                    "ilegível está gravado no lugar do texto. Só um backup recupera o original."
                )
            )
        if totals["unreadable"]:
            raise CommandError(
                f"{_count(totals['unreadable'], 'valor ilegível', 'valores ilegíveis')} com as chaves "
                "configuradas. Nada foi alterado neles; não descarte nenhuma chave antiga."
            )

    def _process_model(self, model, fields, totals, options):
        raw = {f"raw_{index}": Cast(F(field.name), TextField()) for index, field in enumerate(fields)}
        last_pk = None
        while True:
            # O lote fica travado até gravar, para não desfazer uma edição simultânea.
            with transaction.atomic():
                queryset = model._base_manager.annotate(**raw).order_by("pk")
                if last_pk is not None:
                    queryset = queryset.filter(pk__gt=last_pk)
                if not options["dry_run"]:
                    queryset = queryset.select_for_update()
                rows = list(queryset.values_list("pk", *raw)[: options["batch_size"]])
                for pk, *tokens in rows:
                    changes = {}
                    for field, token in zip(fields, tokens, strict=True):
                        new_token = self._reencrypt(field, pk, token, totals)
                        if new_token is not None:
                            changes[field.name] = Value(new_token, output_field=TextField())
                    if changes and not options["dry_run"]:
                        # update() não mexe em updated_at nem dispara sinais.
                        model._base_manager.filter(pk=pk).update(**changes)
            if len(rows) < options["batch_size"]:
                return
            last_pk = rows[-1][0]

    def _reencrypt(self, field: models.Field, pk, token: str | None, totals) -> str | None:
        """Texto cifrado novo, ou ``None`` quando não há o que gravar."""

        if not token:
            return None
        text = encrypted.try_decrypt(token)
        if text is None:
            totals["unreadable"] += 1
            self.stdout.write(f"Ilegível: {field.model._meta.label}.{field.name}: pk={pk}")
            return None
        if encrypted.contains_placeholder(text):
            totals["lost"] += 1
            self.stdout.write(f"Já perdido: {field.model._meta.label}.{field.name}: pk={pk}")
        if encrypted.is_current(token):
            totals["current"] += 1
            return None
        totals["rewritten"] += 1
        return encrypted.encrypt_unchecked(text)
