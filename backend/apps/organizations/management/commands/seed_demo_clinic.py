"""Cria a clínica de demonstração com dados fictícios (só desenvolvimento)."""

from __future__ import annotations

from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.organizations.demo import data
from apps.organizations.demo.seed import DemoClinicExists, seed_demo_clinic

DEFAULT_CREDENTIALS_FILE = ".env.demo-acessos"


class Command(BaseCommand):
    help = (
        "Cria a Clínica Ipê Amarelo, fictícia, com um perfil por papel, pacientes, agenda, "
        "evoluções e financeiro. As senhas vão para um arquivo local, nunca para a saída."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--credentials-file",
            default=str(Path(settings.BASE_DIR) / DEFAULT_CREDENTIALS_FILE),
            help=f"Onde gravar e-mails e senhas (padrão: backend/{DEFAULT_CREDENTIALS_FILE}, ignorado pelo Git).",
        )

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("seed_demo_clinic só roda em desenvolvimento (DEBUG=True).")
        try:
            result = seed_demo_clinic()
        except DemoClinicExists as exc:
            raise CommandError(str(exc)) from exc

        path = Path(options["credentials_file"])
        path.parent.mkdir(parents=True, exist_ok=True)
        lines = [
            f"# Acessos da clínica fictícia {data.ORG_NAME}. Só desenvolvimento; não versione.",
            "",
        ]
        for label, email, password in result.credentials:
            lines += [f"# {label}", f"EMAIL={email}", f"SENHA={password}", ""]
        path.write_text("\n".join(lines), encoding="utf-8")

        summary = ", ".join(f"{total} {name}" for name, total in result.counts.items())
        self.stdout.write(self.style.SUCCESS(f"{data.ORG_NAME} criada: {summary}."))
        self.stdout.write(f"E-mails e senhas em {path}")
