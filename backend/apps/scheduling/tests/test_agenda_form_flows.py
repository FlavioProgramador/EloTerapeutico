# ruff: noqa: F811  (fixtures do pytest importadas de test_agenda_complete)
"""Fluxos do formulário de nova sessão: lembrete, recorrência, escopo, horários livres e preferências."""

from datetime import datetime, time, timedelta

import pytest
from django.urls import reverse
from django.utils import timezone
from rest_framework import status

from apps.patients.models import Patient
from apps.scheduling.models import (
    AgendaPreferences,
    Appointment,
    AppointmentRecurrence,
    AppointmentReminder,
    Room,
)
from apps.users.models import PracticeSettings, WorkingHours

from .test_agenda_complete import (  # noqa: F401  (fixtures compartilhadas)
    appointment_payload,
    client,
    other_patient,
    other_therapist,
    patient,
    therapist,
)


def next_weekday_at(weekday: int, hour: int = 10, minute: int = 0, weeks_ahead: int = 1) -> datetime:
    """Próxima data local no dia da semana pedido, sempre no futuro."""

    today = timezone.localdate()
    days = (weekday - today.weekday()) % 7 + 7 * weeks_ahead
    target = today + timedelta(days=days)
    return timezone.make_aware(datetime.combine(target, time(hour, minute)))


def create(client, patient, **overrides):
    start = overrides.pop("start", None) or next_weekday_at(0)
    return client.post(
        reverse("appointment-list"),
        appointment_payload(patient, start=start, **overrides),
        format="json",
    )


# ------------------------------------------------------------------ lembrete


@pytest.mark.django_db
def test_reminder_is_queued_with_practice_lead_time(client, patient, therapist):
    PracticeSettings.objects.create(user=therapist, reminder_minutes=120)
    patient.whatsapp = "11987654321"
    patient.save(update_fields=["whatsapp"])
    start = next_weekday_at(0)

    response = create(client, patient, start=start, send_whatsapp_reminder=True)

    assert response.status_code == status.HTTP_201_CREATED, response.data
    reminder = AppointmentReminder.objects.get(appointment_id=response.data["id"])
    assert reminder.status == AppointmentReminder.Status.PENDING
    assert reminder.channel == AppointmentReminder.Channel.WHATSAPP
    assert reminder.scheduled_for == start - timedelta(minutes=120)
    assert reminder.recipient_masked == "***4321"

    queue = client.get(reverse("appointment-reminder-list"))
    assert queue.status_code == status.HTTP_200_OK
    assert [item["id"] for item in queue.data["results"]] == [reminder.id]


@pytest.mark.django_db
def test_reminder_is_not_queued_when_unchecked(client, patient):
    response = create(client, patient, send_whatsapp_reminder=False)
    assert response.status_code == status.HTTP_201_CREATED
    assert not AppointmentReminder.objects.exists()


@pytest.mark.django_db
def test_patient_opt_out_wins_over_form_toggle(client, patient):
    patient.reminders_enabled = False
    patient.save(update_fields=["reminders_enabled"])
    response = create(client, patient, send_whatsapp_reminder=True)
    assert response.status_code == status.HTTP_201_CREATED
    assert not AppointmentReminder.objects.exists()


@pytest.mark.django_db
def test_cancel_and_reschedule_keep_reminder_queue_in_sync(client, patient):
    response = create(client, patient, send_whatsapp_reminder=True)
    appointment_id = response.data["id"]
    reminder = AppointmentReminder.objects.get(appointment_id=appointment_id)

    new_start = next_weekday_at(1, hour=14)
    moved = client.post(
        reverse("appointment-reschedule", args=[appointment_id]),
        {"start_time": new_start.isoformat(), "end_time": (new_start + timedelta(minutes=50)).isoformat()},
        format="json",
    )
    assert moved.status_code == status.HTTP_200_OK, moved.data
    reminder.refresh_from_db()
    assert reminder.scheduled_for == new_start - timedelta(minutes=1440)

    cancelled = client.post(
        reverse("appointment-cancel", args=[appointment_id]),
        {"cancellation_reason": "Paciente pediu"},
        format="json",
    )
    assert cancelled.status_code == status.HTTP_200_OK
    reminder.refresh_from_db()
    assert reminder.status == AppointmentReminder.Status.CANCELLED


# --------------------------------------------------------------- recorrência


@pytest.mark.django_db
def test_recurring_series_queues_one_reminder_per_session(client, patient):
    response = create(
        client,
        patient,
        is_recurring=True,
        recurrence_frequency="weekly",
        recurrence_max_occurrences=3,
        send_whatsapp_reminder=True,
    )
    assert response.status_code == status.HTTP_201_CREATED, response.data
    recurrence = AppointmentRecurrence.objects.get()
    assert recurrence.appointments.count() == 3
    assert AppointmentReminder.objects.filter(appointment__recurrence=recurrence).count() == 3


@pytest.mark.django_db
def test_custom_weekdays_every_two_weeks(client, patient):
    start = next_weekday_at(0)
    response = create(
        client,
        patient,
        start=start,
        is_recurring=True,
        recurrence_frequency="custom",
        recurrence_weekdays=[0, 3],
        recurrence_interval=2,
        recurrence_max_occurrences=4,
    )
    assert response.status_code == status.HTTP_201_CREATED, response.data
    dates = [timezone.localtime(item.start_time).date() for item in Appointment.objects.order_by("start_time")]
    first = start.date()
    assert dates == [
        first,
        first + timedelta(days=3),
        first + timedelta(days=14),
        first + timedelta(days=17),
    ]


@pytest.mark.django_db
def test_custom_recurrence_requires_the_first_weekday(client, patient):
    response = create(
        client,
        patient,
        start=next_weekday_at(0),
        is_recurring=True,
        recurrence_frequency="custom",
        recurrence_weekdays=[2],
        recurrence_max_occurrences=4,
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "recurrence_weekdays" in response.data["error"]["details"]
    assert not Appointment.objects.exists()


@pytest.mark.django_db
def test_recurrence_until_end_date(client, patient):
    start = next_weekday_at(0)
    response = create(
        client,
        patient,
        start=start,
        is_recurring=True,
        recurrence_frequency="weekly",
        recurrence_ends_on=(start.date() + timedelta(days=21)).isoformat(),
    )
    assert response.status_code == status.HTTP_201_CREATED, response.data
    assert Appointment.objects.count() == 4


@pytest.mark.django_db
def test_recurrence_without_count_or_end_is_rejected(client, patient):
    response = create(client, patient, is_recurring=True, recurrence_frequency="weekly")
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "recurrence_max_occurrences" in response.data["error"]["details"]


@pytest.mark.django_db
def test_recurrence_conflict_error_or_skip(client, patient, other_patient, therapist):
    start = next_weekday_at(0)
    # Sessão já marcada na segunda semana da série.
    Appointment.objects.create(
        patient=Patient.objects.create(
            full_name="Paciente Fictício Conflito",
            therapist=therapist,
            status=Patient.Status.ACTIVE,
            is_active=True,
        ),
        therapist=therapist,
        start_time=start + timedelta(weeks=1),
        end_time=start + timedelta(weeks=1, minutes=50),
        session_value=150,
    )
    series = {
        "start": start,
        "is_recurring": True,
        "recurrence_frequency": "weekly",
        "recurrence_max_occurrences": 3,
    }
    blocked = create(client, patient, **series)
    assert blocked.status_code == status.HTTP_400_BAD_REQUEST
    assert Appointment.objects.filter(patient=patient).count() == 0

    skipped = create(client, patient, recurrence_conflict_strategy="skip", **series)
    assert skipped.status_code == status.HTTP_201_CREATED, skipped.data
    assert Appointment.objects.filter(patient=patient).count() == 2


def _series(client, patient, count=4):
    response = create(
        client,
        patient,
        is_recurring=True,
        recurrence_frequency="weekly",
        recurrence_max_occurrences=count,
        send_whatsapp_reminder=True,
    )
    assert response.status_code == status.HTTP_201_CREATED, response.data
    return list(Appointment.objects.filter(patient=patient).order_by("start_time"))


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("scope", "expected_cancelled"),
    [("occurrence", [1]), ("following", [1, 2, 3]), ("all", [0, 1, 2, 3])],
)
def test_cancel_by_scope(client, patient, scope, expected_cancelled):
    items = _series(client, patient)
    response = client.post(
        reverse("appointment-cancel", args=[items[1].id]),
        {"cancellation_reason": "Férias do paciente", "scope": scope},
        format="json",
    )
    assert response.status_code == status.HTTP_200_OK, response.data
    for index, item in enumerate(items):
        item.refresh_from_db()
        expected = Appointment.Status.CANCELLED if index in expected_cancelled else Appointment.Status.SCHEDULED
        assert item.status == expected, (scope, index)
    pending = AppointmentReminder.objects.filter(status=AppointmentReminder.Status.PENDING).count()
    assert pending == 4 - len(expected_cancelled)


@pytest.mark.django_db
def test_cancel_by_scope_requires_reason(client, patient):
    items = _series(client, patient, count=2)
    response = client.post(
        reverse("appointment-cancel", args=[items[0].id]),
        {"cancellation_reason": " ", "scope": "all"},
        format="json",
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert all(item.status == Appointment.Status.SCHEDULED for item in Appointment.objects.all())


@pytest.mark.django_db
def test_edit_only_this_occurrence_with_time(client, patient):
    items = _series(client, patient, count=3)
    recurrence = items[0].recurrence
    response = client.post(
        reverse("appointment-recurrence-apply-change", args=[recurrence.id]),
        {
            "scope": "occurrence",
            "occurrence_id": items[1].id,
            "changes": {"start_time": "15:30", "duration_minutes": 60},
        },
        format="json",
    )
    assert response.status_code == status.HTTP_200_OK, response.data
    items[1].refresh_from_db()
    local = timezone.localtime(items[1].start_time)
    assert (local.hour, local.minute) == (15, 30)
    assert items[1].end_time - items[1].start_time == timedelta(minutes=60)
    items[2].refresh_from_db()
    assert timezone.localtime(items[2].start_time).hour == 10


@pytest.mark.django_db
def test_edit_this_and_following(client, patient):
    items = _series(client, patient, count=3)
    recurrence = items[0].recurrence
    response = client.post(
        reverse("appointment-recurrence-apply-change", args=[recurrence.id]),
        {"scope": "following", "occurrence_id": items[1].id, "changes": {"start_time": "16:00"}},
        format="json",
    )
    assert response.status_code == status.HTTP_200_OK, response.data
    hours = [timezone.localtime(Appointment.objects.get(pk=item.pk).start_time).hour for item in items]
    assert hours == [10, 16, 16]
    reminder = AppointmentReminder.objects.get(appointment=items[2])
    assert reminder.scheduled_for == Appointment.objects.get(pk=items[2].pk).start_time - timedelta(minutes=1440)


# ------------------------------------------------------------ horários livres


def _slots(client, target_date, **extra):
    return client.post(
        reverse("appointment-check-availability"),
        {"date": target_date.isoformat(), "duration": 50, **extra},
        format="json",
    )


@pytest.mark.django_db
def test_free_slots_use_default_hours_when_nothing_configured(client):
    response = _slots(client, next_weekday_at(0).date())
    assert response.status_code == status.HTTP_200_OK
    starts = [item["start"] for item in response.data]
    assert starts[0] == "08:00"
    # Sessões de 50 min sem intervalo: 8h00, 8h50, ... até 17h10 (termina às 18h).
    assert starts[-1] == "17:10"
    assert len(starts) == 12

    sunday = _slots(client, next_weekday_at(6).date())
    assert sunday.data == []


@pytest.mark.django_db
def test_free_slots_follow_configuration_and_skip_busy_times(client, patient, therapist):
    WorkingHours.objects.create(therapist=therapist, weekday=0, start_time=time(9), end_time=time(12))
    PracticeSettings.objects.create(user=therapist, appointment_interval_minutes=10)
    day = next_weekday_at(0, hour=9, minute=10)
    Appointment.objects.create(
        patient=patient,
        therapist=therapist,
        start_time=day,
        end_time=day + timedelta(minutes=50),
        session_value=150,
    )
    response = _slots(client, day.date())
    assert [item["start"] for item in response.data] == ["10:00", "11:00"]

    # Terça não está no expediente configurado.
    assert _slots(client, next_weekday_at(1).date()).data == []


# -------------------------------------------------------------- preferências


@pytest.mark.django_db
def test_agenda_settings_defaults_and_update(client, therapist):
    url = reverse("agenda-settings")
    initial = client.get(url)
    assert initial.status_code == status.HTTP_200_OK
    assert initial.data["working_hours_configured"] is False
    assert [day["is_active"] for day in initial.data["working_hours"]] == [True] * 5 + [False] * 2
    assert initial.data["preferences"]["default_view"] == "month"

    payload = {
        "working_hours": [
            {"weekday": day, "start_time": "07:30", "end_time": "19:00", "is_active": day < 6} for day in range(7)
        ],
        "session_duration": 60,
        "interval_minutes": 10,
        "minimum_notice_hours": 12,
        "preferences": {
            "default_view": "week",
            "week_starts_on": 1,
            "day_start_hour": 8,
            "day_end_hour": 20,
            "show_cancelled": False,
            "hide_past": True,
            "compact": True,
        },
    }
    saved = client.patch(url, payload, format="json")
    assert saved.status_code == status.HTTP_200_OK, saved.data
    assert saved.data["working_hours_configured"] is True
    assert saved.data["working_hours"][5] == {
        "weekday": 5,
        "start_time": "07:30",
        "end_time": "19:00",
        "is_active": True,
    }
    therapist.refresh_from_db()
    assert therapist.default_session_duration == 60
    practice = PracticeSettings.objects.get(user=therapist)
    assert (practice.appointment_interval_minutes, practice.minimum_booking_notice_hours) == (10, 12)
    prefs = AgendaPreferences.objects.get(user=therapist)
    assert (prefs.default_view, prefs.week_starts_on, prefs.hide_past, prefs.compact) == ("week", 1, True, True)

    # Atualização parcial mexe só no que veio.
    partial = client.patch(url, {"preferences": {"hide_past": False}}, format="json")
    assert partial.status_code == status.HTTP_200_OK
    prefs.refresh_from_db()
    assert prefs.hide_past is False and prefs.compact is True


@pytest.mark.django_db
def test_agenda_settings_rejects_invalid_ranges(client):
    url = reverse("agenda-settings")
    bad_hours = client.patch(
        url,
        {"working_hours": [{"weekday": 0, "start_time": "18:00", "end_time": "08:00", "is_active": True}]},
        format="json",
    )
    assert bad_hours.status_code == status.HTTP_400_BAD_REQUEST
    bad_range = client.patch(url, {"preferences": {"day_start_hour": 20, "day_end_hour": 8}}, format="json")
    assert bad_range.status_code == status.HTTP_400_BAD_REQUEST
    assert not WorkingHours.objects.exists()


@pytest.mark.django_db
def test_agenda_settings_are_per_user(client, therapist, other_therapist):
    client.patch(reverse("agenda-settings"), {"preferences": {"compact": True}}, format="json")
    assert AgendaPreferences.objects.filter(user=therapist, compact=True).exists()
    assert not AgendaPreferences.objects.filter(user=other_therapist).exists()


# ------------------------------------------------------ expediente nas séries


@pytest.fixture
def split_week_hours(therapist):
    """Segunda das 9h às 18h, quinta só à tarde; os outros dias sem expediente próprio."""

    WorkingHours.objects.create(therapist=therapist, weekday=0, start_time=time(9), end_time=time(18))
    WorkingHours.objects.create(therapist=therapist, weekday=3, start_time=time(13), end_time=time(18))


def _monday_and(weekday: int, **overrides) -> dict:
    return {
        "is_recurring": True,
        "recurrence_frequency": "custom",
        "recurrence_weekdays": [0, weekday],
        "recurrence_max_occurrences": 4,
        **overrides,
    }


@pytest.mark.django_db
def test_series_outside_working_hours_is_refused_with_every_date(client, patient, split_week_hours):
    monday = next_weekday_at(0)
    thursdays = [monday + timedelta(days=3), monday + timedelta(days=10)]

    # A mesma quinta, sozinha, já é recusada.
    single = create(client, patient, start=thursdays[0])
    assert single.status_code == status.HTTP_400_BAD_REQUEST

    response = create(client, patient, start=monday, **_monday_and(3))

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.data
    message = str(response.data["error"]["details"]["start_time"])
    assert "fora do expediente" in message
    for thursday in thursdays:
        assert f"{thursday:%d/%m/%Y} (13:00–18:00)" in message
    assert not Appointment.objects.exists()
    assert not AppointmentRecurrence.objects.exists()


@pytest.mark.django_db
def test_series_can_skip_dates_outside_working_hours_and_tells_which(client, patient, therapist, split_week_hours):
    monday = next_weekday_at(0)
    Appointment.objects.create(
        patient=Patient.objects.create(
            full_name="Paciente Fictício Ocupado",
            therapist=therapist,
            status=Patient.Status.ACTIVE,
            is_active=True,
        ),
        therapist=therapist,
        start_time=monday + timedelta(weeks=1),
        end_time=monday + timedelta(weeks=1, minutes=50),
        session_value=150,
    )

    response = create(client, patient, start=monday, **_monday_and(3, recurrence_conflict_strategy="skip"))

    assert response.status_code == status.HTTP_201_CREATED, response.data
    assert [item.start_time for item in Appointment.objects.filter(patient=patient)] == [monday]
    assert response.data["skipped_occurrences"] == [
        {"date": (monday + timedelta(days=3)).date().isoformat(), "reason": "working_hours"},
        {"date": (monday + timedelta(days=7)).date().isoformat(), "reason": "conflict"},
        {"date": (monday + timedelta(days=10)).date().isoformat(), "reason": "working_hours"},
    ]


@pytest.mark.django_db
@pytest.mark.parametrize("inactive_row", [False, True])
def test_series_accepts_days_without_active_hours_like_a_single_session(
    client, patient, therapist, split_week_hours, inactive_row
):
    if inactive_row:
        WorkingHours.objects.create(
            therapist=therapist, weekday=1, start_time=time(13), end_time=time(18), is_active=False
        )
    monday = next_weekday_at(0)

    single = create(client, patient, start=monday + timedelta(days=1, weeks=8))
    assert single.status_code == status.HTTP_201_CREATED, single.data

    response = create(client, patient, start=monday, **_monday_and(1))

    assert response.status_code == status.HTTP_201_CREATED, response.data
    assert Appointment.objects.filter(recurrence__isnull=False).count() == 4
    assert response.data["skipped_occurrences"] == []


@pytest.mark.django_db
@pytest.mark.parametrize(("first_offset", "field"), [(0, "start_time"), (3, "first_appointment_at")])
def test_package_series_follows_working_hours(client, patient, therapist, split_week_hours, first_offset, field):
    response = client.post(
        reverse("patient-package-list"),
        {
            "patient": patient.id,
            "therapist": therapist.id,
            "name": "Pacote fictício",
            "sessions_contracted": 4,
            "total_value": "600.00",
            "valid_from": timezone.localdate().isoformat(),
            "generate_charge": False,
            "auto_schedule": True,
            "first_appointment_at": (next_weekday_at(0) + timedelta(days=first_offset)).isoformat(),
            "frequency": "custom",
            "weekdays": [0, 3],
        },
        format="json",
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.data
    assert "fora do expediente" in str(response.data["error"]["details"][field])
    assert not Appointment.objects.exists()


@pytest.mark.django_db
def test_editing_only_notes_reads_working_hours_in_local_time(client, patient, split_week_hours):
    """17h em São Paulo é 20h em UTC: a sessão continua dentro do expediente."""

    created = create(client, patient, start=next_weekday_at(0, hour=17))
    assert created.status_code == status.HTTP_201_CREATED, created.data

    response = client.patch(
        reverse("appointment-detail", args=[created.data["id"]]), {"notes": "Levar formulário."}, format="json"
    )

    assert response.status_code == status.HTTP_200_OK, response.data


@pytest.mark.django_db
def test_session_ending_on_the_next_day_is_outside_working_hours(client, patient, split_week_hours):
    """23h30–0h20: a hora do término (0h20) é menor que 18h, mas já é outro dia."""

    response = create(client, patient, start=next_weekday_at(0, hour=23, minute=30))

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.data
    assert "fora do expediente (09:00–18:00)" in str(response.data["error"]["details"]["start_time"])
    assert not Appointment.objects.exists()


@pytest.mark.django_db
def test_series_with_dates_ending_on_the_next_day_is_refused(client, patient, split_week_hours):
    # A terça não tem expediente próprio, então só as segundas ficam de fora.
    tuesday = next_weekday_at(1, hour=23, minute=30)

    response = create(client, patient, start=tuesday, **_monday_and(1))

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.data
    message = str(response.data["error"]["details"]["start_time"])
    for days in (6, 13):
        assert f"{tuesday + timedelta(days=days):%d/%m/%Y} (09:00–18:00)" in message
    assert not Appointment.objects.exists()


# ------------------------------------------- expediente ao alterar uma série


def _apply_change(client, items, scope, changes, index=1):
    return client.post(
        reverse("appointment-recurrence-apply-change", args=[items[0].recurrence_id]),
        {"scope": scope, "occurrence_id": items[index].id, "changes": changes},
        format="json",
    )


def _saved(items):
    fields = ("start_time", "end_time", "notes", "session_value", "modality", "room_id", "recurrence_id")
    return list(Appointment.objects.filter(pk__in=[item.pk for item in items]).order_by("pk").values(*fields))


@pytest.mark.django_db
@pytest.mark.parametrize("scope", ["following", "all"])
@pytest.mark.parametrize(
    "changes",
    [{"start_time": "17:30"}, {"start_time": "08:00"}, {"start_time": "23:30"}, {"duration_minutes": 540}],
)
def test_bulk_change_outside_working_hours_is_refused_with_every_date(
    client, patient, split_week_hours, scope, changes
):
    items = _series(client, patient, count=3)
    before = _saved(items)

    response = _apply_change(client, items, scope, changes)

    assert response.status_code == status.HTTP_400_BAD_REQUEST, response.data
    message = str(response.data["error"]["details"]["start_time"])
    changed = items[1:] if scope == "following" else items
    dates = [f"{timezone.localtime(item.start_time):%d/%m/%Y} (09:00–18:00)" for item in changed]
    assert f"fora do expediente: {', '.join(dates)}." in message
    # Nada pela metade: nem as sessões, nem a série nova do escopo "following".
    assert _saved(items) == before
    recurrence = AppointmentRecurrence.objects.get()
    assert (recurrence.start_time, recurrence.duration_minutes) == (time(10), 50)
    assert recurrence.ends_on == items[0].recurrence.ends_on


@pytest.mark.django_db
@pytest.mark.parametrize("scope", ["following", "all"])
def test_bulk_change_inside_working_hours_still_works(client, patient, split_week_hours, scope):
    items = _series(client, patient, count=3)

    response = _apply_change(client, items, scope, {"start_time": "17:00", "duration_minutes": 60})

    assert response.status_code == status.HTTP_200_OK, response.data
    items[2].refresh_from_db()
    assert timezone.localtime(items[2].start_time).time() == time(17)
    assert timezone.localtime(items[2].end_time).time() == time(18)


@pytest.mark.django_db
@pytest.mark.parametrize("scope", ["following", "all"])
@pytest.mark.parametrize(
    "changes",
    [
        {"notes": "Levar formulário.", "session_value": "180.00"},
        # A tela de recorrências sempre envia horário e duração, mesmo sem mudá-los.
        {"start_time": "10:00", "duration_minutes": 50, "modality": "online"},
    ],
)
def test_series_already_outside_working_hours_accepts_other_edits(client, patient, therapist, scope, changes):
    items = _series(client, patient, count=3)
    WorkingHours.objects.create(therapist=therapist, weekday=0, start_time=time(13), end_time=time(18))

    response = _apply_change(client, items, scope, changes)

    assert response.status_code == status.HTTP_200_OK, response.data
    last = Appointment.objects.get(pk=items[2].pk)
    assert last.start_time == items[2].start_time
    assert last.notes == changes.get("notes", items[2].notes)
    assert last.modality == changes.get("modality", items[2].modality)


@pytest.mark.django_db
def test_series_already_outside_working_hours_accepts_a_new_room(client, patient, therapist):
    items = _series(client, patient, count=3)
    WorkingHours.objects.create(therapist=therapist, weekday=0, start_time=time(13), end_time=time(18))
    room = Room.objects.create(organization=items[0].organization, name="Sala fictícia")

    response = _apply_change(client, items, "all", {"room": room.pk})

    assert response.status_code == status.HTTP_200_OK, response.data
    assert set(Appointment.objects.values_list("room_id", flat=True)) == {room.pk}


@pytest.mark.django_db
def test_notes_edit_is_not_refused_by_a_session_moved_on_its_own(client, patient, therapist):
    """Uma exceção remarcada para dentro do expediente não trava a edição das notas da série."""

    items = _series(client, patient, count=3)
    WorkingHours.objects.create(therapist=therapist, weekday=0, start_time=time(13), end_time=time(18))
    assert _apply_change(client, items, "occurrence", {"start_time": "14:00"}).status_code == status.HTTP_200_OK

    response = _apply_change(client, items, "all", {"notes": "Levar formulário."}, index=0)

    assert response.status_code == status.HTTP_200_OK, response.data
