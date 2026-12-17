"""Conteúdo inventado da clínica de demonstração.

Nenhum nome, e-mail, telefone ou registro aqui pertence a uma pessoa real. Os
e-mails usam o domínio reservado ``example.test``; não há CPF.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from apps.organizations.models import OrganizationMembership

ORG_NAME = "Clínica Ipê Amarelo"
ORG_SLUG = "clinica-ipe-amarelo"
DOMAIN = "ipeamarelo.example.test"

Role = OrganizationMembership.Role
Status = OrganizationMembership.Status


@dataclass(frozen=True)
class Person:
    key: str
    full_name: str
    org_role: str
    label: str
    status: str = Status.ACTIVE
    profession: str = ""
    specialty: str = ""
    crp_number: str = ""

    @property
    def email(self) -> str:
        return f"{self.key}@{DOMAIN}"


# A primeira pessoa é a proprietária. Há um perfil por papel, mais um
# terapeuta suspenso para testar o bloqueio.
PEOPLE: tuple[Person, ...] = (
    Person(
        "marina",
        "Marina Ficticia Souza",
        Role.OWNER,
        "Proprietária e psicóloga",
        profession="Psicóloga",
        specialty="Terapia Cognitivo-Comportamental",
        crp_number="06/999001",
    ),
    Person(
        "rafael",
        "Rafael Exemplo Lima",
        Role.THERAPIST,
        "Psicólogo (vê só os próprios pacientes)",
        profession="Psicólogo",
        specialty="Psicanálise",
        crp_number="06/999002",
    ),
    Person(
        "julia",
        "Júlia Modelo Alves",
        Role.RECEPTIONIST,
        "Recepcionista (agenda e cadastro, sem financeiro)",
    ),
    Person(
        "admin",
        "Carlos Exemplo Rocha",
        Role.ADMIN,
        "Administrador (tudo, menos prontuário sigiloso e transferir a clínica)",
    ),
    Person("financeiro", "Patrícia Modelo Dias", Role.FINANCE, "Financeiro (financeiro, relatórios e pacientes)"),
    Person("leitura", "Beatriz Teste Nunes", Role.VIEWER, "Somente leitura (vê pacientes e agenda, não altera)"),
    Person(
        "diego",
        "Diego Ficticio Ramos",
        Role.THERAPIST,
        "Terapeuta suspenso (deve ser barrado)",
        status=Status.SUSPENDED,
        profession="Psicólogo",
    ),
)


@dataclass(frozen=True)
class PatientSeed:
    full_name: str
    therapist_key: str
    status: str
    modality: str
    session_value: Decimal
    frequency: str
    insurance: str = ""
    # (dia da semana, 0 = segunda; hora). Sem horário fixo, não há sessões.
    slot: tuple[int, int] | None = None


PATIENTS: tuple[PatientSeed, ...] = (
    PatientSeed("Ana Clara Ficticia", "marina", "active", "in_person", Decimal("200.00"), "weekly", slot=(0, 9)),
    PatientSeed("Bruno Exemplo Santos", "marina", "active", "online", Decimal("200.00"), "weekly", slot=(0, 14)),
    PatientSeed(
        "Camila Modelo Ferreira",
        "marina",
        "active",
        "hybrid",
        Decimal("180.00"),
        "weekly",
        insurance="Saúde Fictícia",
        slot=(1, 10),
    ),
    PatientSeed("Daniel Teste Oliveira", "marina", "active", "in_person", Decimal("200.00"), "biweekly", slot=(2, 16)),
    PatientSeed(
        "Eduarda Ficticia Costa", "marina", "evaluation", "in_person", Decimal("250.00"), "weekly", slot=(3, 9)
    ),
    PatientSeed("Felipe Exemplo Martins", "marina", "discharged", "in_person", Decimal("200.00"), "weekly"),
    PatientSeed("Gabriela Modelo Ribeiro", "rafael", "active", "in_person", Decimal("180.00"), "weekly", slot=(0, 10)),
    PatientSeed("Henrique Teste Almeida", "rafael", "active", "online", Decimal("180.00"), "weekly", slot=(1, 15)),
    PatientSeed(
        "Isabela Ficticia Gomes",
        "rafael",
        "active",
        "in_person",
        Decimal("180.00"),
        "biweekly",
        insurance="Saúde Fictícia",
        slot=(2, 11),
    ),
    PatientSeed("João Pedro Exemplo Lima", "rafael", "active", "online", Decimal("160.00"), "weekly", slot=(3, 18)),
    PatientSeed(
        "Larissa Modelo Barbosa", "rafael", "waiting_return", "in_person", Decimal("180.00"), "monthly", slot=(4, 10)
    ),
    PatientSeed("Marcos Teste Pereira", "rafael", "inactive", "in_person", Decimal("180.00"), "weekly"),
)

# Paciente cuja primeira evolução fica sigilosa (para testar quem a enxerga).
CONFIDENTIAL_PATIENT = "Camila Modelo Ferreira"
CONFIDENTIAL_TEXT = "[SIGILOSO] Relato fictício de conteúdo sensível, visível só para quem pode ver sigilo."

EVOLUTION_TEXTS: tuple[str, ...] = (
    "Paciente relata semana mais tranquila. Trabalhamos registro de pensamentos e combinamos tarefa para a próxima sessão.",
    "Sessão focada em rotina de sono. Paciente trouxe exemplos da semana; revisamos estratégias de higiene do sono.",
    "Retomamos objetivos terapêuticos. Paciente percebe avanço na comunicação com a família.",
    "Paciente chegou ansioso com prazos do trabalho. Exercício de respiração e organização de prioridades.",
    "Discussão sobre limites nas relações. Paciente identificou situações recorrentes e possíveis respostas.",
    "Revisão da tarefa de casa. Boa adesão; ajustamos a frequência dos registros.",
)

ROOMS = (
    {"name": "Sala 1 — Ipê", "location": "Térreo", "capacity": 2, "color": "#D97706"},
    {"name": "Sala 2 — Jacarandá", "location": "1º andar", "capacity": 4, "color": "#7C3AED"},
    {"name": "Sala virtual", "is_virtual": True, "color": "#0EA5E9"},
)

# fornecedor, categoria de despesa (nome do catálogo padrão), categoria da transação,
# descrição, valor fixo (None = varia no mês), dia de vencimento
MONTHLY_BILLS = (
    ("Imobiliária Fictícia Ltda.", "Aluguel", "rent", "Aluguel do consultório", Decimal("3200.00"), 5),
    ("Provedor Exemplo Internet", "Internet e telefone", "utilities", "Internet fibra", Decimal("149.90"), 10),
    ("Companhia de Energia Fictícia", "Energia elétrica", "utilities", "Conta de energia", None, 15),
    ("Software Modelo S.A.", "Software e assinaturas", "software", "Assinatura de software", Decimal("89.00"), 20),
    ("Limpeza Teste ME", "Material de limpeza", "material", "Material de limpeza", None, 25),
)
