"""Sincronização da agenda por links iCal (dados fictícios)."""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment, CalendarSync, ScheduleBlock
from apps.scheduling.services.calendar_sync import (
    disable_import,
    import_busy,
    normalize_import_url,
    parse_busy,
    set_import_url,
)

pytestmark = pytest.mark.django_db

SYNC = "/api/v1/scheduling/calendar-sync/"
SP = ZoneInfo("America/Sao_Paulo")


@pytest.fixture(autouse=True)
def _fresh_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.calendario@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-calendario")
    receptionist = make_user("recepcao.calendario@example.test", "Bruno Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST, default=True)
    patient = make_patient(organization, therapist)  # "Paciente Fictício"
    return {"therapist": therapist, "organization": organization, "receptionist": receptionist, "patient": patient}


def _appointment(clinic, *, days=2, status=Appointment.Status.SCHEDULED, modality=Appointment.Modality.IN_PERSON):
    start = timezone.now() + timedelta(days=days)
    return Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=status,
        modality=modality,
        session_value=Decimal("150.00"),
    )


def _feed_path(url: str) -> str:
    return url[url.index("/api/v1/public/calendar/") :]


def test_feed_lists_sessions_with_initials_only(clinic):
    online = _appointment(clinic, modality=Appointment.Modality.ONLINE)
    _appointment(clinic, days=3, status=Appointment.Status.CANCELLED)
    client = client_for(clinic["therapist"], clinic["organization"])
    data = client.post(SYNC, {"action": "enable_feed"}, format="json").json()
    assert data["feed_enabled"] is True and data["feed_url"].endswith(".ics")

    response = APIClient().get(_feed_path(data["feed_url"]))
    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/calendar")
    body = response.content.decode()
    assert "BEGIN:VCALENDAR" in body and body.count("BEGIN:VEVENT") == 1
    assert f"UID:appointment-{online.pk}@elo-terapeutico" in body
    assert "SUMMARY:Sessão · P.F. (online)" in body
    assert "Paciente Fictício" not in body
    assert all(len(line.encode()) <= 75 for line in body.split("\r\n"))


def test_rotating_or_disabling_the_feed_invalidates_the_old_link(clinic):
    client = client_for(clinic["therapist"], clinic["organization"])
    old = _feed_path(client.post(SYNC, {"action": "enable_feed"}, format="json").json()["feed_url"])
    new = _feed_path(client.post(SYNC, {"action": "rotate_feed"}, format="json").json()["feed_url"])
    assert old != new
    assert APIClient().get(old).status_code == 404
    assert APIClient().get(new).status_code == 200
    client.post(SYNC, {"action": "disable_feed"}, format="json")
    assert APIClient().get(new).status_code == 404


def test_import_url_only_accepts_known_calendar_hosts():
    assert normalize_import_url("webcal://calendar.google.com/calendar/ical/x/private-abc/basic.ics").startswith(
        "https://calendar.google.com/"
    )
    assert normalize_import_url("https://outlook.office365.com/owa/calendar/abc/reachcalendar.ics")
    assert normalize_import_url("https://p01-caldav.icloud.com/published/2/abc")
    for bad in (
        "http://calendar.google.com/basic.ics",
        "https://intranet.local/cal.ics",
        "https://169.254.169.254/latest",
        "https://calendar.google.com.evil.example/basic.ics",
        "https://user:pass@calendar.google.com/basic.ics",
        "https://calendar.google.com:8443/basic.ics",
        "file:///etc/passwd",
    ):
        with pytest.raises(ValidationError):
            normalize_import_url(bad)


ICS = "\r\n".join(
    [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:pontual",
        "DTSTART:20261202T130000Z",
        "DTEND:20261202T140000Z",
        "SUMMARY:Dentista (não deve ser guardado)",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:semanal",
        "DTSTART;TZID=America/Sao_Paulo:20261201T180000",
        "DTEND;TZID=America/Sao_Paulo:20261201T190000",
        "RRULE:FREQ=WEEKLY;COUNT=4",
        "EXDATE;TZID=America/Sao_Paulo:20261208T180000",
        "SUMMARY:Pilates",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:livre",
        "DTSTART:20261203T120000Z",
        "DTEND:20261203T130000Z",
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:cancelado",
        "DTSTART:20261204T120000Z",
        "DTEND:20261204T130000Z",
        "STATUS:CANCELLED",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:feriado",
        "DTSTART;VALUE=DATE:20261225",
        "DTEND;VALUE=DATE:20261226",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
)
WINDOW_START = datetime(2026, 12, 1, tzinfo=SP)
WINDOW_END = datetime(2027, 1, 31, tzinfo=SP)


def test_parse_busy_expands_repeats_and_skips_free_time():
    busy = parse_busy(ICS, window_start=WINDOW_START, window_end=WINDOW_END, default_tz=SP)
    starts = [start.astimezone(SP).strftime("%d/%m %H:%M") for start, _ in busy]
    # Pontual (13h UTC = 10h em SP) e Pilates semanal sem o dia 08/12; livre, cancelado e feriado ficam de fora.
    assert starts == ["01/12 18:00", "02/12 10:00", "15/12 18:00", "22/12 18:00"]
    assert all(end - start == timedelta(hours=1) for start, end in busy)


def test_import_replaces_only_imported_blocks(clinic):
    sync = CalendarSync.objects.create(organization=clinic["organization"], therapist=clinic["therapist"])
    set_import_url(sync, "https://calendar.google.com/calendar/ical/x/private-abc/basic.ics")
    manual = ScheduleBlock.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        start_time=WINDOW_START,
        end_time=WINDOW_START + timedelta(hours=1),
    )
    assert import_busy(sync, now=WINDOW_START - timedelta(hours=1), text=ICS) == 4
    imported = ScheduleBlock.objects.filter(calendar_sync=sync)
    assert imported.count() == 4
    assert {block.notes for block in imported} == {"Agenda pessoal (importada)"}
    assert import_busy(sync, now=WINDOW_START - timedelta(hours=1), text=ICS) == 4  # sem duplicar
    assert ScheduleBlock.objects.filter(calendar_sync=sync).count() == 4
    sync.refresh_from_db()
    assert sync.last_import_ok is True

    disable_import(sync)
    assert not ScheduleBlock.objects.filter(calendar_sync=sync).exists()
    assert ScheduleBlock.objects.filter(pk=manual.pk).exists()


def test_failed_import_keeps_previous_blocks_and_reports(clinic):
    sync = CalendarSync.objects.create(organization=clinic["organization"], therapist=clinic["therapist"])
    set_import_url(sync, "https://calendar.google.com/calendar/ical/x/private-abc/basic.ics")
    import_busy(sync, now=WINDOW_START - timedelta(hours=1), text=ICS)
    sync.import_url = "https://intranet.local/cal.ics"  # alterado por fora: a busca recusa
    assert import_busy(sync, now=WINDOW_START - timedelta(hours=1)) == -1
    sync.refresh_from_db()
    assert sync.last_import_ok is False and sync.last_import_error
    assert ScheduleBlock.objects.filter(calendar_sync=sync).count() == 4


def test_calendar_settings_are_for_professionals_only(clinic):
    receptionist = client_for(clinic["receptionist"], clinic["organization"])
    assert receptionist.get(SYNC).status_code == 403
    therapist = client_for(clinic["therapist"], clinic["organization"])
    bad = therapist.post(SYNC, {"action": "set_import", "url": "https://intranet.local/x.ics"}, format="json")
    assert bad.status_code == 400
