"""Cadastros da clínica (dados fictícios): papéis, isolamento, uso e migração."""

from __future__ import annotations

from datetime import timedelta
from importlib import import_module

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.models import ExpenseCategory, FinancialTransaction, Supplier
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment, HealthInsurance, InsurancePrice, Room, ServiceType

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
TYPES = "/api/v1/scheduling/service-types/"
INSURANCES = "/api/v1/scheduling/insurances/"
ROOMS = "/api/v1/scheduling/rooms/"
APPOINTMENTS = "/api/v1/scheduling/appointments/"
SUGGEST = "/api/v1/scheduling/booking-suggestion/"
CATEGORIES = "/api/v1/finances/expense-categories/"
SUPPLIERS = "/api/v1/finances/suppliers/"
CATALOGS = (
    (TYPES, {"name": "Novo", "duration_minutes": 40}),
    (INSURANCES, {"name": "Novo"}),
    (CATEGORIES, {"name": "Novo"}),
    (SUPPLIERS, {"name": "Novo"}),
)


@pytest.fixture
def team():
    owner = make_user("dona.cadastros@example.test", "Dona Fictícia")
    org = make_organization(owner, "cadastros-ficticia")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"owner": owner}
    for role in (Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE):
        user = make_user(f"{role}.cadastros@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    return {"org": org, **people}


def api(team, who):
    return client_for(team[who], team["org"])


@pytest.fixture
def stranger():
    user = make_user("fora.cadastros@example.test", "Pessoa de Fora")
    org = make_organization(user, "outra-cadastros")
    OrganizationMembership.objects.filter(organization=org).update(role=Role.OWNER)
    return {"org": org, "owner": user}


def booking(team, **extra):
    patient = extra.pop("patient", None) or make_patient(team["org"], team["owner"], cpf="")
    start = (timezone.localtime() + timedelta(days=30)).replace(hour=10, minute=0, second=0, microsecond=0)
    return {
        "patient": patient.pk,
        "therapist": team["owner"].pk,
        "start_time": start.isoformat(),
        "end_time": (start + timedelta(minutes=50)).isoformat(),
        "session_value": "100.00",
        **extra,
    }


# --- Comuns -----------------------------------------------------------------------


def test_new_organization_starts_with_catalogs_and_no_values(team):
    client = api(team, "owner")
    types, insurances = client.get(TYPES).json(), client.get(INSURANCES).json()
    assert {"Avaliação", "Psicoterapia", "Retorno"} <= {item["name"] for item in types}
    assert all(item["default_value"] is None for item in types)
    assert insurances and all(item["prices"] == [] for item in insurances)
    assert len(client.get(CATEGORIES).json()) == 13
    assert client.get(SUPPLIERS).json() == []


@pytest.mark.parametrize(("url", "payload"), CATALOGS)
def test_owner_crud_and_duplicate_names(team, url, payload):
    client = api(team, "owner")
    created = client.post(url, payload, format="json")
    assert created.status_code == 201, created.content
    assert client.post(url, {**payload, "name": "  nOVO "}, format="json").status_code == 400
    assert client.post(url, {**payload, "name": "   "}, format="json").status_code == 400
    item = f"{url}{created.json()['id']}/"
    assert client.patch(item, {"name": "Renomeado"}, format="json").json()["name"] == "Renomeado"
    assert client.delete(item).json() == {"deactivated": False}
    assert client.get(item).status_code == 404


@pytest.mark.parametrize(("url", "payload"), CATALOGS)
def test_therapist_and_receptionist_cannot_change(team, url, payload):
    for who in ("therapist", "receptionist"):
        assert api(team, who).post(url, payload, format="json").status_code == 403
    assert api(team, "therapist").get(url).status_code == 200


def test_receptionist_sees_agenda_but_not_finance_catalogs(team):
    client = api(team, "receptionist")
    assert client.get(TYPES).status_code == 200 and client.get(INSURANCES).status_code == 200
    assert client.get(CATEGORIES).status_code == 403 and client.get(SUPPLIERS).status_code == 403


def test_finance_role_manages_only_finance_catalogs(team):
    client = api(team, "finance")
    assert client.post(CATEGORIES, {"name": "Frete"}, format="json").status_code == 201
    assert client.post(TYPES, {"name": "Frete"}, format="json").status_code == 403


@pytest.mark.parametrize(("url", "payload"), CATALOGS)
def test_other_organization_sees_and_changes_nothing(team, stranger, url, payload):
    item = api(team, "owner").post(url, payload, format="json").json()["id"]
    client = api(stranger, "owner")
    assert item not in {row["id"] for row in client.get(url).json()}
    assert client.patch(f"{url}{item}/", {"name": "X"}, format="json").status_code == 404
    assert client.delete(f"{url}{item}/").status_code == 404


# --- Tipos e sessões ---------------------------------------------------------------


def test_appointment_uses_the_registered_type(team):
    custom = ServiceType.objects.get(organization=team["org"], name="Fonoaudiologia")
    client = api(team, "owner")
    response = client.post(APPOINTMENTS, booking(team, service_type=custom.pk), format="json")
    assert response.status_code == 201, response.content
    appointment = Appointment.objects.get()
    assert appointment.service_type == custom and appointment.appointment_type == "other"
    row = client.get(f"{APPOINTMENTS}{appointment.pk}/").json()
    assert row["type_display"] == "Fonoaudiologia"
    # Em uso: desativa e a sessão continua mostrando o nome.
    assert client.delete(f"{TYPES}{custom.pk}/").json() == {"deactivated": True}
    assert client.get(f"{APPOINTMENTS}{appointment.pk}/").json()["type_display"] == "Fonoaudiologia"
    assert custom.pk not in {item["id"] for item in client.get(f"{TYPES}?active=1").json()}


def test_old_code_only_request_still_works(team):
    response = api(team, "owner").post(APPOINTMENTS, booking(team, appointment_type="assessment"), format="json")
    assert response.status_code == 201
    assert Appointment.objects.get().service_type.name == "Avaliação"


def test_type_of_another_organization_is_refused(team, stranger):
    foreign = ServiceType.objects.filter(organization=stranger["org"]).first()
    response = api(team, "owner").post(APPOINTMENTS, booking(team, service_type=foreign.pk), format="json")
    assert response.status_code == 400 and not Appointment.objects.exists()


def test_system_type_is_deactivated_instead_of_deleted(team):
    item = ServiceType.objects.get(organization=team["org"], name="Retorno")
    assert api(team, "owner").delete(f"{TYPES}{item.pk}/").json() == {"deactivated": True}
    assert ServiceType.objects.filter(pk=item.pk, is_active=False).exists()


@pytest.mark.parametrize("payload", [{"duration_minutes": 5}, {"duration_minutes": 300}, {"default_value": "-1"}])
def test_invalid_type_values(team, payload):
    assert api(team, "owner").post(TYPES, {"name": "X", **payload}, format="json").status_code == 400


def test_series_keeps_the_type(team):
    custom = ServiceType.objects.get(organization=team["org"], name="Psicopedagogia")
    payload = booking(
        team,
        service_type=custom.pk,
        is_recurring=True,
        recurrence_frequency="weekly",
        recurrence_max_occurrences=3,
    )
    assert api(team, "owner").post(APPOINTMENTS, payload, format="json").status_code == 201
    assert Appointment.objects.filter(service_type=custom).count() == 3


# --- Convênios e sugestão ----------------------------------------------------------


def insured(team, name="Unimed", value=0):
    patient = make_patient(team["org"], team["owner"], cpf="")
    patient.payer_type, patient.insurance_name, patient.session_value = "insurance", name, value
    patient.save()
    return patient


def test_suggestion_goes_from_specific_to_general(team):
    item = ServiceType.objects.get(organization=team["org"], name="Avaliação")
    patient = insured(team, "unimed", 80)
    insurance = HealthInsurance.objects.get(organization=team["org"], name="Unimed")
    client = api(team, "owner")
    query = {"patient": patient.pk, "service_type": item.pk, "therapist": team["owner"].pk}

    def result():
        data = client.get(SUGGEST, query).json()
        return data["source"], data["value"], data["duration_minutes"]

    price = InsurancePrice.objects.create(insurance=insurance, service_type=item, amount=120)
    assert result() == ("insurance", "120.00", 60)
    insurance.is_active = False
    insurance.save()
    assert result() == ("patient", "80.00", 60)
    price.delete()
    patient.session_value = 0
    patient.save()
    item.default_value = 95
    item.save()
    assert result() == ("service_type", "95.00", 60)
    item.default_value = None
    item.save()
    team["owner"].default_session_value = 70
    team["owner"].save()
    assert result() == ("default", "70.00", 60)
    team["owner"].default_session_value = 0
    team["owner"].save()
    assert result() == (None, None, 60)


def test_suggestion_does_not_leak_patients(team, stranger):
    patient = insured(team)
    assert api(team, "therapist").get(SUGGEST, {"patient": patient.pk}).status_code == 404
    assert api(stranger, "owner").get(SUGGEST, {"patient": patient.pk}).status_code == 404
    assert api(team, "finance").get(SUGGEST).status_code == 403


def test_insurance_prices_are_replaced_and_validated(team, stranger):
    client = api(team, "owner")
    item = ServiceType.objects.get(organization=team["org"], name="Avaliação")
    foreign = ServiceType.objects.filter(organization=stranger["org"]).first()
    insurance = HealthInsurance.objects.get(organization=team["org"], name="Amil")
    url = f"{INSURANCES}{insurance.pk}/"
    price = {"service_type": item.pk, "amount": "90.00"}
    assert client.patch(url, {"prices": [price]}, format="json").json()["prices"] == [price]
    assert client.patch(url, {"name": "Amil"}, format="json").json()["prices"] == [price]
    for bad in ([price, price], [{**price, "service_type": foreign.pk}], [{**price, "amount": "0"}]):
        assert client.patch(url, {"prices": bad}, format="json").status_code == 400
    assert client.patch(url, {"prices": []}, format="json").json()["prices"] == []


def test_renaming_an_insurance_updates_only_this_clinics_patients(team, stranger):
    patient = insured(team, "Unimed")
    other = make_patient(stranger["org"], stranger["owner"], cpf="")
    other.payer_type, other.insurance_name = "insurance", "Unimed"
    other.save()
    insurance = HealthInsurance.objects.get(organization=team["org"], name="Unimed")
    client = api(team, "owner")
    client.patch(f"{INSURANCES}{insurance.pk}/", {"name": "Unimed Rio"}, format="json")
    patient.refresh_from_db()
    other.refresh_from_db()
    assert patient.insurance_name == "Unimed Rio" and other.insurance_name == "Unimed"
    # Com pacientes, remover só desativa.
    assert client.delete(f"{INSURANCES}{insurance.pk}/").json() == {"deactivated": True}


# --- Salas -------------------------------------------------------------------------


def test_clinic_room_serves_the_team_but_therapist_cannot_change_it(team):
    created = api(team, "owner").post(ROOMS, {"name": "Sala 1", "therapist": None, "color": "#8247FF"}, format="json")
    assert created.status_code == 201, created.content
    item = f"{ROOMS}{created.json()['id']}/"
    therapist = api(team, "therapist")
    assert "Sala 1" in {row["name"] for row in therapist.get(ROOMS).json()}
    assert therapist.patch(item, {"name": "Minha"}, format="json").status_code == 404
    assert therapist.delete(item).status_code == 404
    own = therapist.post(ROOMS, {"name": "Sala própria"}, format="json")
    assert own.status_code == 201 and own.json()["therapist"] == team["therapist"].pk
    assert api(team, "owner").post(ROOMS, {"name": "sala 1"}, format="json").status_code == 400
    assert api(team, "owner").post(ROOMS, {"name": "Cor", "color": "roxo"}, format="json").status_code == 400


def test_therapist_books_in_the_clinic_room_but_not_in_a_colleagues(team):
    clinic = Room.objects.create(organization=team["org"], name="Clínica")
    colleague = Room.objects.create(organization=team["org"], name="Colega", therapist=team["therapist"])
    client = api(team, "owner")
    assert client.post(APPOINTMENTS, booking(team, room=colleague.pk), format="json").status_code == 400
    assert client.post(APPOINTMENTS, booking(team, room=clinic.pk), format="json").status_code == 201


def test_virtual_room_is_for_online_and_never_conflicts(team):
    room = Room.objects.create(organization=team["org"], name="Virtual", is_virtual=True)
    physical = Room.objects.create(organization=team["org"], name="Física")
    client = api(team, "owner")
    online = {"modality": "online", "confirm_alerts": False}
    assert client.post(APPOINTMENTS, booking(team, room=room.pk), format="json").status_code == 400
    assert client.post(APPOINTMENTS, booking(team, room=physical.pk, **online), format="json").status_code == 400
    assert client.post(APPOINTMENTS, booking(team, room=room.pk, **online), format="json").status_code == 201
    second = client.post(APPOINTMENTS, booking(team, room=room.pk, **online), format="json").content.decode()
    assert "profissional" in second and "sala" not in second


def test_room_in_use_is_deactivated(team):
    room = Room.objects.create(organization=team["org"], name="Usada")
    client = api(team, "owner")
    client.post(APPOINTMENTS, booking(team, room=room.pk), format="json")
    assert client.delete(f"{ROOMS}{room.pk}/").json() == {"deactivated": True}
    assert Appointment.objects.get().room_id == room.pk


# --- Categorias e fornecedores -----------------------------------------------------


def expense(**extra):
    return {
        "transaction_type": "expense",
        "amount": "50.00",
        "due_date": "2026-12-10",
        "description": "Conta fictícia",
        **extra,
    }


def test_expense_uses_category_and_supplier(team):
    client = api(team, "owner")
    category = ExpenseCategory.objects.get(organization=team["org"], name="Água")
    supplier = Supplier.objects.create(organization=team["org"], name="Companhia Fictícia")
    payload = expense(expense_category=category.pk, supplier=supplier.pk)
    response = client.post("/api/v1/finances/", payload, format="json")
    assert response.status_code == 201, response.content
    row = FinancialTransaction.objects.get()
    assert row.category == "utilities" and row.beneficiary == "Companhia Fictícia"
    listed = client.get("/api/v1/finances/").json()["results"][0]
    assert listed["category_display"] == "Água" and listed["supplier_name"] == "Companhia Fictícia"
    assert client.delete(f"{SUPPLIERS}{supplier.pk}/").json() == {"deactivated": True}


def test_catalogs_are_refused_on_income_and_across_organizations(team, stranger):
    client = api(team, "owner")
    category = ExpenseCategory.objects.filter(organization=team["org"]).first()
    foreign = ExpenseCategory.objects.filter(organization=stranger["org"]).first()
    income = {**expense(expense_category=category.pk), "transaction_type": "income"}
    assert client.post("/api/v1/finances/", income, format="json").status_code == 400
    assert client.post("/api/v1/finances/", expense(expense_category=foreign.pk), format="json").status_code == 400
    supplier = {"name": "X", "category": foreign.pk}
    assert client.post(SUPPLIERS, supplier, format="json").status_code == 400


def test_supplier_bank_is_private_encrypted_and_never_audited(team):
    supplier = Supplier.objects.create(organization=team["org"], name="Fornecedor")
    url = f"{SUPPLIERS}{supplier.pk}/bank/"
    data = {"bank_code": "001", "bank_agency": "1234", "bank_account": "55555-4"}
    assert api(team, "finance").patch(url, data, format="json").status_code == 200
    assert api(team, "owner").get(url).json()["bank_account"] == "55555-4"
    assert api(team, "therapist").get(url).status_code == 403
    assert api(team, "therapist").patch(url, data, format="json").status_code == 403
    listed = api(team, "therapist").get(SUPPLIERS).content.decode()
    assert "55555" not in listed and '"has_bank":true' in listed
    with connection.cursor() as cursor:
        cursor.execute("SELECT bank_account FROM financeiro_supplier")
        assert "55555" not in cursor.fetchone()[0]
    assert not any("55555" in str(row) for row in AuditLog.objects.values())


def test_supplier_document_is_validated(team):
    client = api(team, "owner")
    assert client.post(SUPPLIERS, {"name": "X", "document": "123"}, format="json").status_code == 400
    created = client.post(SUPPLIERS, {"name": "X", "document": "11222333000181"}, format="json")
    assert created.json()["document"] == "11.222.333/0001-81"


# --- Migração ----------------------------------------------------------------------


def test_migration_links_history_and_keeps_used_insurance_names(team):
    patient = insured(team, "UNIMED Centro")
    appointment = Appointment.objects.create(
        organization=team["org"],
        therapist=team["owner"],
        patient=patient,
        appointment_type="assessment",
        start_time=timezone.now(),
        end_time=timezone.now() + timedelta(minutes=50),
        session_value=1,
    )
    for model in (InsurancePrice, HealthInsurance, ServiceType, ExpenseCategory):
        model.objects.all().delete()
    agenda = import_module("apps.scheduling.migrations.0015_seed_catalogs")
    finance = import_module("apps.finances.migrations.0016_seed_catalogs")
    for _ in range(2):  # repetir não duplica
        agenda.seed(django_apps, None)
        finance.seed(django_apps, None)
    appointment.refresh_from_db()
    assert appointment.service_type.name == "Avaliação" and appointment.appointment_type == "assessment"
    assert HealthInsurance.objects.filter(organization=team["org"], name="UNIMED Centro").count() == 1
    assert ServiceType.objects.filter(organization=team["org"]).count() == 9
    assert ExpenseCategory.objects.filter(organization=team["org"]).count() == 13
