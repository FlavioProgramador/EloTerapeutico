"""Clínica e feriados (dados fictícios): papéis, isolamento, migração e agenda."""

from __future__ import annotations

from datetime import date, time, timedelta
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
from apps.organizations.models import ClinicHoliday, ClinicProfile, OrganizationMembership
from apps.organizations.services.clinic import good_friday
from apps.scheduling.models import Appointment, ScheduleBlock
from apps.users.models import PracticeSettings, WorkingHours

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
APPOINTMENTS = "/api/v1/scheduling/appointments/"


@pytest.fixture
def team():
    owner = make_user("dona.clinica@example.test", "Dona Fictícia")
    org = make_organization(owner, "clinica-ficticia")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"owner": owner}
    for role in (Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE):
        user = make_user(f"{role}.clinica@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    return {"org": org, "url": f"/api/v1/organizations/{org.pk}", **people}


def api(team, who):
    return client_for(team[who], team["org"])


def errors(response):
    data = response.json()
    return data.get("error", {}).get("details", data)


def test_owner_updates_clinic_and_uf_sets_the_timezone(team):
    response = api(team, "owner").patch(
        f"{team['url']}/clinic/",
        {
            "name": "Espaço Fictício",
            "document": "11222333000181",
            "address": {"city": "Manaus", "state": "AM"},
            "opening_hours": [{"weekday": 0, "start": "08:00", "end": "18:00"}],
        },
        format="json",
    )
    assert response.status_code == 200, response.content
    data = response.json()
    assert data["document"] == "11.222.333/0001-81" and data["timezone"] == "America/Manaus"
    assert data["opening_hours"] == [{"weekday": 0, "start": "08:00", "end": "18:00"}]
    team["org"].refresh_from_db()
    assert team["org"].name == "Espaço Fictício"
    # Escolher o fuso à mão depois não é desfeito ao salvar o mesmo endereço.
    api(team, "owner").patch(f"{team['url']}/clinic/", {"timezone": "America/Sao_Paulo"}, format="json")
    again = api(team, "owner").patch(f"{team['url']}/clinic/", {"address": {"state": "AM"}}, format="json")
    assert again.json()["timezone"] == "America/Sao_Paulo"


@pytest.mark.parametrize(
    "payload",
    [
        {"document": "123"},
        {"cnae": "12"},
        {"ibge_city_code": "35503"},
        {"grid_minutes": 7},
        {"day_start": "20:00", "day_end": "08:00"},
        {"opening_hours": [{"weekday": 1, "start": "18:00", "end": "08:00"}]},
        {"opening_hours": [{"weekday": 1, "start": "08:00", "end": "09:00"}] * 2},
        {"timezone": "Marte/Base"},
    ],
)
def test_invalid_clinic_data_is_rejected(team, payload):
    assert api(team, "owner").patch(f"{team['url']}/clinic/", payload, format="json").status_code == 400


@pytest.mark.parametrize("who", ["therapist", "receptionist", "finance"])
def test_only_managers_change_clinic_and_holidays(team, who):
    client = api(team, who)
    assert client.get(f"{team['url']}/clinic/").status_code == 200
    assert client.patch(f"{team['url']}/clinic/", {"name": "X"}, format="json").status_code == 403
    payload = {"name": "Folga", "date": "2027-01-04"}
    assert client.post(f"{team['url']}/holidays/", payload, format="json").status_code == 403
    assert client.post(f"{team['url']}/holidays/national/").status_code == 403


def test_bank_is_private_encrypted_and_never_audited(team):
    url = f"{team['url']}/clinic/bank/"
    payload = {"bank_code": "001", "bank_agency": "1234", "bank_account": "98765-4"}
    assert api(team, "finance").patch(url, payload, format="json").status_code == 200
    assert api(team, "owner").get(url).json()["bank_account"] == "98765-4"
    assert api(team, "therapist").get(url).status_code == 403
    assert api(team, "receptionist").get(url).status_code == 403
    assert "98765" not in api(team, "therapist").get(f"{team['url']}/clinic/").content.decode()
    with connection.cursor() as cursor:
        cursor.execute("SELECT bank_account FROM organizations_clinicprofile")
        assert "98765" not in cursor.fetchone()[0]
    assert not any("98765" in str(row) for row in AuditLog.objects.values())


def test_professional_cpf_stays_apart_from_the_clinic_document(team):
    api(team, "owner").patch(f"{team['url']}/clinic/", {"document": "11222333000181"}, format="json")
    url = f"{team['url']}/clinic/professional/"
    payload = {"council_type": "CRP", "crp_number": "06/123456", "council_region": "sp", "cpf": "52998224725"}
    response = api(team, "owner").patch(url, payload, format="json")
    assert response.status_code == 200, response.content
    assert response.json()["council_region"] == "SP" and response.json()["cpf"] == "529.982.247-25"
    team["org"].refresh_from_db()
    assert team["org"].document == "11.222.333/0001-81"
    assert api(team, "therapist").get(url).json()["cpf"] == ""  # cada um vê só o próprio
    assert api(team, "receptionist").get(url).status_code == 403


def test_other_organization_cannot_reach_anything(team):
    stranger = make_user("fora.clinica@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-ficticia")
    OrganizationMembership.objects.filter(organization=other).update(role=Role.OWNER)
    holiday = ClinicHoliday.objects.create(organization=team["org"], name="Folga", date=date(2027, 1, 4))
    client = client_for(stranger, other)
    for path in ("clinic", "clinic/bank", "clinic/professional", "clinic/logo", "holidays"):
        assert client.get(f"{team['url']}/{path}/").status_code == 404
    # Nem passando pela própria organização com o id alheio.
    own = f"/api/v1/organizations/{other.pk}/holidays/{holiday.pk}/"
    assert client.delete(own).status_code == 404 and ClinicHoliday.objects.filter(pk=holiday.pk).exists()


def test_holiday_crud_and_national_list(team):
    client = api(team, "owner")
    payload = {"name": "Folga", "date": "2027-01-04"}
    created = client.post(f"{team['url']}/holidays/", payload, format="json")
    assert created.status_code == 201 and created.json()["alert_on_booking"] is True
    assert client.post(f"{team['url']}/holidays/", payload, format="json").status_code == 400
    leap = {"name": "Bissexto", "date": "2028-02-29", "repeats_yearly": True}
    assert client.post(f"{team['url']}/holidays/", leap, format="json").status_code == 400
    assert client.post(f"{team['url']}/holidays/national/").json()["created"] == 11
    assert client.post(f"{team['url']}/holidays/national/").json()["created"] == 0
    url = f"{team['url']}/holidays/{created.json()['id']}/"
    assert client.patch(url, {"is_closed": False}, format="json").json()["is_closed"] is False
    assert client.delete(url).status_code == 204


def test_good_friday_dates():
    assert good_friday(2026) == date(2026, 4, 3)
    assert good_friday(2027) == date(2027, 3, 26)


# --- Agenda -----------------------------------------------------------------------


@pytest.fixture
def booking(team):
    start = (timezone.localtime() + timedelta(days=30)).replace(hour=10, minute=0, second=0, microsecond=0)
    patients = [make_patient(team["org"], team["owner"], cpf="") for _ in range(2)]
    return {
        "start": start,
        "payload": {
            "patient": patients[0].pk,
            "therapist": team["owner"].pk,
            "start_time": start.isoformat(),
            "end_time": (start + timedelta(minutes=50)).isoformat(),
            "session_value": "100.00",
        },
        "other": patients[1],
    }


def occupy(team, booking):
    return Appointment.objects.create(
        organization=team["org"],
        therapist=team["owner"],
        patient=booking["other"],
        start_time=booking["start"],
        end_time=booking["start"] + timedelta(minutes=50),
        session_value=100,
    )


def test_conflict_asks_for_confirmation_then_saves(team, booking):
    occupy(team, booking)
    client = api(team, "owner")
    refused = client.post(APPOINTMENTS, booking["payload"], format="json")
    assert refused.status_code == 400 and "confirmation" in errors(refused)
    assert client.post(APPOINTMENTS, {**booking["payload"], "confirm_alerts": True}, format="json").status_code == 201


def test_alert_off_saves_without_asking(team, booking):
    occupy(team, booking)
    ClinicProfile.objects.create(organization=team["org"], alert_conflicts=False)
    assert api(team, "owner").post(APPOINTMENTS, booking["payload"], format="json").status_code == 201


def test_schedule_block_is_never_bypassed(team, booking):
    ClinicProfile.objects.create(organization=team["org"], alert_conflicts=False)
    ScheduleBlock.objects.create(
        organization=team["org"],
        therapist=team["owner"],
        start_time=booking["start"],
        end_time=booking["start"] + timedelta(hours=2),
    )
    response = api(team, "owner").post(APPOINTMENTS, {**booking["payload"], "confirm_alerts": True}, format="json")
    assert response.status_code == 400 and "confirmation" not in errors(response)


def test_holiday_and_conflict_come_in_the_same_alert(team, booking):
    occupy(team, booking)
    ClinicHoliday.objects.create(organization=team["org"], name="Padroeira", date=booking["start"].date())
    client = api(team, "owner")
    body = client.post(APPOINTMENTS, booking["payload"], format="json").content.decode()
    assert "Padroeira" in body and "profissional" in body
    saved = client.post(APPOINTMENTS, {**booking["payload"], "confirm_alerts": True}, format="json")
    assert saved.status_code == 201
    # Editar só as notas não volta a perguntar pelo feriado.
    appointment = Appointment.objects.get(patient_id=booking["payload"]["patient"])
    Appointment.objects.exclude(pk=appointment.pk).delete()
    edited = client.patch(f"{APPOINTMENTS}{appointment.pk}/", {"notes": "ok"}, format="json")
    assert edited.status_code == 200, edited.content


def test_holiday_inside_a_series_is_reported(team, booking):
    later = booking["start"].date() + timedelta(days=7)
    ClinicHoliday.objects.create(organization=team["org"], name="Meio da série", date=later)
    payload = {
        **booking["payload"],
        "is_recurring": True,
        "recurrence_frequency": "weekly",
        "recurrence_max_occurrences": 3,
    }
    response = api(team, "owner").post(APPOINTMENTS, payload, format="json")
    assert response.status_code == 400 and "Meio da série" in response.content.decode()


def test_holiday_without_alert_does_not_ask(team, booking):
    ClinicHoliday.objects.create(
        organization=team["org"], name="Sem aviso", date=booking["start"].date(), alert_on_booking=False
    )
    assert api(team, "owner").post(APPOINTMENTS, booking["payload"], format="json").status_code == 201


def test_closed_holiday_offers_no_slots_and_opening_hours_are_the_default(team, booking):
    client = api(team, "owner")
    url, day = f"{APPOINTMENTS}check-availability/", booking["start"].date()
    ClinicProfile.objects.create(
        organization=team["org"], opening_hours=[{"weekday": day.weekday(), "start": "13:00", "end": "15:00"}]
    )
    slots = client.post(url, {"date": str(day), "duration": 50}, format="json").json()
    assert slots and slots[0]["start"] == "13:00"
    ClinicHoliday.objects.create(organization=team["org"], name="Fechado", date=day)
    assert client.post(url, {"date": str(day), "duration": 50}, format="json").json() == []


def test_agenda_settings_expose_the_clinic_rules(team):
    ClinicProfile.objects.create(organization=team["org"], grid_minutes=15, day_start=time(8), day_end=time(19, 30))
    clinic = api(team, "therapist").get("/api/v1/scheduling/agenda-settings/").json()["clinic"]
    assert clinic == {"grid_minutes": 15, "day_start_hour": 8, "day_end_hour": 20, "alert_conflicts": True}


# --- Migração ---------------------------------------------------------------------


def test_migration_copies_the_owner_data_and_keeps_the_source(team):
    PracticeSettings.objects.filter(user=team["owner"]).delete()
    PracticeSettings.objects.create(
        user=team["owner"],
        trade_name="Razão Fictícia",
        document="529.982.247-25",
        address={"city": "Recife"},
        bank_account="111-1",
        logo="practice-logos/ficticia.png",
    )
    WorkingHours.objects.create(therapist=team["owner"], weekday=2, start_time=time(9), end_time=time(12))
    module = import_module("apps.organizations.migrations.0003_copy_clinic_data")
    module.copy_clinic_data(django_apps, None)
    module.copy_clinic_data(django_apps, None)  # repetir não duplica nem sobrescreve
    profile = ClinicProfile.objects.get(organization=team["org"])
    assert profile.address == {"city": "Recife"} and profile.bank_account == "111-1"
    assert profile.logo.name == "practice-logos/ficticia.png"
    assert profile.opening_hours == [{"weekday": 2, "start": "09:00", "end": "12:00"}]
    team["org"].refresh_from_db()
    assert team["org"].legal_name == "Razão Fictícia"
    assert PracticeSettings.objects.get(user=team["owner"]).bank_account == "111-1"


def test_removing_one_logo_keeps_the_shared_file(team):
    from apps.users.api.settings_views import _delete_stored_file

    deleted: list[str] = []

    class Storage:
        def delete(self, name):
            deleted.append(name)

    ClinicProfile.objects.create(organization=team["org"], logo="practice-logos/ficticia.png")
    _delete_stored_file(Storage(), "practice-logos/ficticia.png")
    assert deleted == []
    ClinicProfile.objects.update(logo="")
    _delete_stored_file(Storage(), "practice-logos/ficticia.png")
    assert deleted == ["practice-logos/ficticia.png"]
