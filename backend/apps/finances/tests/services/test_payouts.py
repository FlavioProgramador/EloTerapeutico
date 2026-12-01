"""Repasses (dados fictícios): regras, fechamentos, despesa, papéis e rotina automática."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, transaction

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.models import (
    ExpenseCategory,
    FinancialTransaction,
    PayoutClosing,
    PayoutItem,
    PayoutRule,
    PayoutSettings,
)
from apps.finances.services import payouts as service
from apps.finances.services.payments import register_payment
from apps.organizations.models import Organization, OrganizationMembership
from apps.scheduling.models import Appointment, HealthInsurance, ServiceType

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
MONTH = date(2026, 10, 1)
URL = "/api/v1/finances/payouts/"
RULES = "/api/v1/finances/payout-rules/"


@pytest.fixture
def team():
    owner = make_user("dona.repasse@example.test", "Dona Fictícia")
    org = make_organization(owner, "clinica-repasse")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"owner": owner}
    for role in (Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER):
        user = make_user(f"{role}.repasse@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    colleague = make_user("colega.repasse@example.test", "Colega Fictícia")
    add_member(org, colleague, Role.THERAPIST, default=True)
    return {
        "org": org,
        "colleague": colleague,
        "patient": make_patient(org, people["therapist"], "Paciente Fictício"),
        **people,
    }


def api(team, who="owner"):
    return client_for(team[who], team["org"])


def session(team, day=10, *, who="therapist", value=200, status="completed", start=None, **extra):
    start = start or datetime(2026, 10, day, 15, tzinfo=UTC)
    return Appointment.objects.create(
        organization=team["org"],
        patient=extra.pop("patient", team["patient"]),
        therapist=team[who],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=value,
        status=status,
        **extra,
    )


def rule(team, value=50, kind="percent", **scope):
    return PayoutRule.objects.create(organization=team["org"], kind=kind, value=value, **scope)


def generate(team, who="owner", **extra):
    return api(team, who).post(f"{URL}generate/", {"month": "2026-10", **extra}, format="json")


def draft(team):
    response = generate(team)
    assert response.status_code == 201, response.content
    return response.json()[0]["id"]


def confirm(team, pk, who="owner"):
    return api(team, who).post(f"{URL}{pk}/confirm/", {"due_date": "2026-11-10"}, format="json")


def month(team, who="owner", value="2026-10"):
    return api(team, who).get(URL, {"month": value})


# --- Regras ---------------------------------------------------------------------------


def test_most_specific_rule_wins(team):
    insurance = HealthInsurance.objects.create(organization=team["org"], name="Plano Fictício")
    kind = ServiceType.objects.create(organization=team["org"], name="Tipo fictício")
    team["patient"].payer_type, team["patient"].insurance_name = "insurance", "PLANO FICTÍCIO"
    team["patient"].save()
    appointment = session(team, service_type=kind)

    def chosen():
        return service.RuleBook.load(team["org"]).find(appointment)

    assert chosen() is None
    for scope in (
        {},
        {"therapist": team["therapist"]},
        {"service_type": kind},
        {"service_type": kind, "therapist": team["therapist"]},
        {"insurance": insurance},
        {"insurance": insurance, "therapist": team["therapist"]},
        {"patient": team["patient"]},
        {"patient": team["patient"], "therapist": team["therapist"]},
    ):
        latest = rule(team, **scope)
        assert chosen() == latest
        # A regra de uma colega nunca vale para esta sessão.
        if "therapist" not in scope:
            rule(team, therapist=team["colleague"], **scope)
        assert chosen() == latest


def test_insurance_rule_needs_an_insurance_patient(team):
    insurance = HealthInsurance.objects.create(organization=team["org"], name="Plano Fictício")
    team["patient"].insurance_name = "Plano Fictício"
    team["patient"].save()
    rule(team, insurance=insurance)
    assert service.RuleBook.load(team["org"]).find(session(team)) is None


@pytest.mark.parametrize(
    ("kind", "value", "base", "expected"),
    [
        ("percent", "50", "200", "100.00"),
        ("percent", "33.33", "100.01", "33.33"),
        ("percent", "12.5", "0.20", "0.03"),
        ("fixed", "80", "0", "80"),
        ("percent", "0", "200", "0.00"),
    ],
)
def test_amounts_are_rounded_to_cents(kind, value, base, expected):
    current = PayoutRule(kind=kind, value=Decimal(value))
    assert service.payout_amount(current, Decimal(base)) == Decimal(expected)


def test_rule_crud_and_duplicates(team):
    client = api(team, "finance")
    created = client.post(RULES, {"kind": "percent", "value": "60", "therapist": team["therapist"].pk}, format="json")
    assert created.status_code == 201, created.content
    again = client.post(RULES, {"kind": "fixed", "value": "10", "therapist": team["therapist"].pk}, format="json")
    assert again.status_code == 400
    pk = created.json()["id"]
    assert client.patch(f"{RULES}{pk}/", {"value": "101"}, format="json").status_code == 400
    assert client.patch(f"{RULES}{pk}/", {"kind": "fixed", "value": "101"}, format="json").json()["value"] == "101.00"
    assert client.patch(f"{RULES}{pk}/", {"value": "-1"}, format="json").status_code == 400
    assert client.delete(f"{RULES}{pk}/").status_code == 204
    assert not PayoutRule.objects.exists()


def test_rule_accepts_one_target_and_only_from_this_clinic(team):
    insurance = HealthInsurance.objects.create(organization=team["org"], name="Plano Fictício")
    both = {"kind": "percent", "value": "50", "insurance": insurance.pk, "patient": team["patient"].pk}
    assert api(team).post(RULES, both, format="json").status_code == 400

    stranger = make_user("fora.repasse@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-repasse")
    foreign = {
        "patient": make_patient(other, stranger, "Paciente de Fora").pk,
        "therapist": stranger.pk,
        "insurance": HealthInsurance.objects.filter(organization=other).first().pk,
        "service_type": ServiceType.objects.filter(organization=other).first().pk,
    }
    for name, pk in foreign.items():
        response = api(team).post(RULES, {"kind": "percent", "value": "50", name: pk}, format="json")
        assert response.status_code == 400, name
    assert not PayoutRule.objects.exists()


def test_catalog_used_by_a_rule_is_only_deactivated(team):
    insurance = HealthInsurance.objects.create(organization=team["org"], name="Plano Fictício")
    rule(team, insurance=insurance)
    response = api(team).delete(f"/api/v1/scheduling/insurances/{insurance.pk}/")
    assert response.json() == {"deactivated": True} and PayoutRule.objects.count() == 1


# --- Mês ------------------------------------------------------------------------------


def test_month_lists_only_realized_sessions_with_warnings(team):
    rule(team, therapist=team["therapist"])
    session(team, 5)
    session(team, 6, value=0)
    session(team, 7, who="colleague")
    for status in ("scheduled", "confirmed", "missed", "cancelled", "rescheduled"):
        session(team, 8, status=status)
    data = month(team).json()
    assert data["open"] == [
        {
            "therapist": team["therapist"].pk,
            "therapist_name": "Pessoa therapist",
            "sessions": 1,
            "base": "200.00",
            "amount": "100.00",
        }
    ]
    assert data["without_rule"] == 1 and data["without_value"] == 1


def test_month_edges_follow_the_clinic_timezone(team):
    rule(team)
    # 1º de novembro às 02h UTC ainda é 31 de outubro em São Paulo.
    session(team, start=datetime(2026, 11, 1, 2, tzinfo=UTC))
    session(team, start=datetime(2026, 10, 1, 2, tzinfo=UTC))
    assert month(team).json()["open"][0]["sessions"] == 1
    Organization.objects.filter(pk=team["org"].pk).update(timezone="Fuso/Inexistente")
    assert month(team).status_code == 200


@pytest.mark.parametrize("value", ["", "2026", "2026-13", "2026-1", "0001-01", "abc"])
def test_invalid_month_is_refused(team, value):
    assert month(team, value=value).status_code == 400


def test_zero_percent_rule_means_no_payout_and_no_warning(team):
    rule(team, value=0)
    session(team)
    data = month(team).json()
    assert data["open"] == [] and data["without_rule"] == data["without_value"] == 0


# --- Fechamentos ----------------------------------------------------------------------


def test_generate_freezes_values_and_session_enters_once(team):
    current = rule(team)
    session(team, 5)
    session(team, 6, value=100)
    pk = draft(team)
    assert PayoutClosing.objects.get(pk=pk).total == Decimal("150.00")
    current.value = 10
    current.save()
    assert PayoutClosing.objects.get(pk=pk).total == Decimal("150.00")
    assert month(team).json()["open"] == []
    item = PayoutItem.objects.first()
    with pytest.raises(IntegrityError), transaction.atomic():
        PayoutItem.objects.create(
            closing_id=pk, appointment=item.appointment, session_at=item.session_at, base_value=1,
            rule_label="x", kind="fixed", rate=1, amount=1,
        )


def test_generating_again_redoes_the_draft(team):
    current = rule(team)
    session(team, 5)
    pk = draft(team)
    current.value = 10
    current.save()
    session(team, 6)
    assert draft(team) == pk
    closing = PayoutClosing.objects.get(pk=pk)
    assert closing.total == Decimal("40.00") and closing.items.count() == 2


def test_generate_for_one_professional_leaves_the_others(team):
    rule(team)
    session(team, 5)
    session(team, 6, who="colleague")
    generate(team)
    total = PayoutClosing.objects.get(therapist=team["colleague"]).total
    PayoutRule.objects.update(value=10)
    assert len(generate(team, therapist=team["therapist"].pk).json()) == 1
    assert PayoutClosing.objects.get(therapist=team["colleague"]).total == total
    assert PayoutClosing.objects.get(therapist=team["therapist"]).total == Decimal("20.00")


def test_draft_without_sessions_left_disappears(team):
    rule(team)
    appointment = session(team)
    draft(team)
    Appointment.objects.filter(pk=appointment.pk).update(status="cancelled")
    assert generate(team).json() == []
    assert not PayoutClosing.objects.exists()


def test_confirm_creates_one_expense_for_the_clinic(team):
    rule(team)
    session(team)
    pk = draft(team)
    response = confirm(team, pk, "finance")
    assert response.status_code == 200, response.content
    expense = FinancialTransaction.objects.get(transaction_type="expense")
    assert expense.amount == Decimal("100.00") and expense.due_date == date(2026, 11, 10)
    assert expense.beneficiary == "Pessoa therapist" and expense.description == "Repasse de outubro de 2026"
    assert expense.expense_category == ExpenseCategory.objects.get(organization=team["org"], name="Repasses")
    # A despesa é da clínica: o profissional não a vê nem a altera no próprio financeiro.
    assert expense.therapist == team["owner"]
    assert api(team, "therapist").get(f"/api/v1/finances/{expense.pk}/").status_code == 404
    assert confirm(team, pk).status_code == 400
    assert FinancialTransaction.objects.filter(transaction_type="expense").count() == 1
    assert generate(team).json() == [] and PayoutClosing.objects.count() == 1


@pytest.mark.parametrize(
    "change",
    [
        {"status": "cancelled"},
        {"session_value": 10},
        {"start_time": datetime(2026, 9, 5, 15, tzinfo=UTC), "end_time": datetime(2026, 9, 5, 16, tzinfo=UTC)},
    ],
)
def test_outdated_draft_cannot_be_confirmed(team, change):
    rule(team)
    appointment = session(team)
    pk = draft(team)
    Appointment.objects.filter(pk=appointment.pk).update(**change)
    assert api(team).get(f"{URL}{pk}/").json()["outdated"] == 1
    assert confirm(team, pk).status_code == 400
    assert not FinancialTransaction.objects.filter(transaction_type="expense").exists()


def test_late_session_goes_to_a_second_closing(team):
    rule(team)
    session(team, 5)
    confirm(team, draft(team))
    session(team, 6)
    second = draft(team)
    assert confirm(team, second).status_code == 200
    assert PayoutClosing.objects.count() == 2
    assert FinancialTransaction.objects.filter(transaction_type="expense").count() == 2


def test_discard_frees_the_sessions(team):
    rule(team)
    session(team)
    pk = draft(team)
    assert api(team).delete(f"{URL}{pk}/").status_code == 204
    assert month(team).json()["open"][0]["sessions"] == 1
    pk = draft(team)
    confirm(team, pk)
    assert api(team).delete(f"{URL}{pk}/").status_code == 400


def test_reopen_cancels_the_unpaid_expense(team):
    rule(team)
    session(team)
    pk = draft(team)
    confirm(team, pk)
    assert api(team).post(f"{URL}{pk}/reopen/").json()["status"] == "draft"
    assert FinancialTransaction.objects.get(transaction_type="expense").payment_status == "cancelled"
    assert confirm(team, pk).status_code == 200
    statuses = FinancialTransaction.objects.filter(transaction_type="expense").values_list("payment_status", flat=True)
    assert sorted(statuses) == ["cancelled", "pending"]


@pytest.mark.parametrize("amount", [Decimal("100.00"), Decimal("30.00")])
def test_paid_closing_cannot_be_reopened(team, amount):
    rule(team)
    session(team)
    pk = draft(team)
    confirm(team, pk)
    expense = FinancialTransaction.objects.get(transaction_type="expense")
    register_payment(financial_transaction=expense, payment_method="pix", paid_at=None, amount=amount, actor=team["owner"])
    assert not api(team).get(f"{URL}{pk}/").json()["can_reopen"]
    assert api(team).post(f"{URL}{pk}/reopen/").status_code == 400
    expense.refresh_from_db()
    assert expense.payment_status in {"paid", "partial"}


def test_deleted_expense_does_not_break_the_closing(team):
    rule(team)
    session(team)
    pk = draft(team)
    confirm(team, pk)
    FinancialTransaction.objects.filter(transaction_type="expense").delete()
    data = api(team).get(f"{URL}{pk}/").json()
    assert data["expense_status"] == "deleted" and data["can_reopen"]
    assert api(team).post(f"{URL}{pk}/reopen/").status_code == 200


def test_reopen_waits_for_the_other_draft(team):
    rule(team)
    session(team, 5)
    pk = draft(team)
    confirm(team, pk)
    session(team, 6)
    draft(team)
    assert api(team).post(f"{URL}{pk}/reopen/").status_code == 400


# --- Papéis e isolamento --------------------------------------------------------------


def test_therapist_sees_only_own_confirmed_closing_and_no_rules(team):
    rule(team)
    session(team, 5)
    session(team, 6, who="colleague")
    ids = {row["therapist"]: row["id"] for row in generate(team).json()}
    own, other = ids[team["therapist"].pk], ids[team["colleague"].pk]
    assert month(team, "therapist").json()["closings"] == []
    confirm(team, own)
    confirm(team, other)
    data = month(team, "therapist").json()
    assert [row["id"] for row in data["closings"]] == [own]
    assert data["own_only"] and not data["can_manage"] and data["open"] == []
    client = api(team, "therapist")
    assert client.get(f"{URL}{own}/").json()["items"][0]["amount"] == "100.00"
    assert client.get(f"{URL}{other}/").status_code == 404
    assert client.get(RULES).status_code == 403


@pytest.mark.parametrize("who", ["therapist", "receptionist", "viewer"])
def test_roles_without_finance_management_change_nothing(team, who):
    current = rule(team)
    session(team)
    pk = draft(team)
    client = api(team, who)
    assert generate(team, who).status_code == 403
    assert confirm(team, pk, who).status_code == 403
    assert client.post(f"{URL}{pk}/reopen/").status_code == 403
    assert client.delete(f"{URL}{pk}/").status_code == 403
    assert client.post(RULES, {"kind": "percent", "value": "1"}, format="json").status_code == 403
    assert client.patch(f"{RULES}{current.pk}/", {"value": "1"}, format="json").status_code == 403
    assert client.delete(f"{RULES}{current.pk}/").status_code == 403
    assert client.patch(f"{RULES}settings/", {"auto_draft": True}, format="json").status_code == 403
    assert PayoutClosing.objects.get().status == "draft" and not PayoutSettings.objects.exists()


@pytest.mark.parametrize("who", ["receptionist", "viewer"])
def test_roles_without_finances_read_nothing(team, who):
    assert month(team, who).status_code == 403
    assert api(team, who).get(RULES).status_code == 403


def test_other_clinic_reaches_nothing(team):
    current = rule(team)
    session(team)
    pk = draft(team)
    stranger = make_user("fora2.repasse@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-repasse-2")
    OrganizationMembership.objects.filter(organization=other, user=stranger).update(role=Role.OWNER)
    client = client_for(stranger, other)
    data = client.get(URL, {"month": "2026-10"}).json()
    assert data["closings"] == [] and data["open"] == []
    assert client.get(RULES).json()["rules"] == []
    for response in (
        client.get(f"{URL}{pk}/"),
        client.delete(f"{URL}{pk}/"),
        client.post(f"{URL}{pk}/confirm/", {"due_date": "2026-11-10"}, format="json"),
        client.post(f"{URL}{pk}/reopen/"),
        client.patch(f"{RULES}{current.pk}/", {"value": "1"}, format="json"),
        client.delete(f"{RULES}{current.pk}/"),
    ):
        assert response.status_code == 404
    client.post(f"{URL}generate/", {"month": "2026-10"}, format="json")
    assert PayoutClosing.objects.count() == 1


# --- Rotina automática ----------------------------------------------------------------


def run(day, hour=12, month_number=11):
    return service.generate_automatic_drafts(now=datetime(2026, month_number, day, hour, tzinfo=UTC))


@pytest.fixture
def auto(team):
    rule(team)
    session(team)
    response = api(team).patch(f"{RULES}settings/", {"auto_draft": True, "draft_day": 5}, format="json")
    assert response.status_code == 200, response.content
    return team


def test_routine_drafts_previous_month_once_and_confirms_nothing(auto):
    assert run(4) == 0
    assert run(5) == 1
    assert PayoutClosing.objects.get().status == "draft" and PayoutClosing.objects.get().month == MONTH
    assert not FinancialTransaction.objects.filter(transaction_type="expense").exists()
    # Um rascunho descartado não volta no mesmo mês.
    PayoutClosing.objects.all().delete()
    assert run(6) == 0
    # Dia escolhido passou com o servidor parado: gera no primeiro dia em que voltar.
    assert run(20, month_number=12) == 0 and PayoutSettings.objects.get().last_auto_month == date(2026, 11, 1)


def test_routine_uses_the_clinic_day_and_previous_year(auto):
    # 5 de novembro às 02h UTC ainda é dia 4 em São Paulo.
    assert run(5, hour=2) == 0
    assert service.previous_month(date(2027, 1, 15)) == date(2026, 12, 1)
    assert service.previous_month(date(2026, 3, 31)) == date(2026, 2, 1)


def test_routine_does_not_touch_a_draft_someone_already_made(auto):
    pk = draft(auto)
    PayoutRule.objects.update(value=10)
    assert run(5) == 0
    assert PayoutClosing.objects.get(pk=pk).total == Decimal("100.00")


def test_routine_ignores_who_did_not_turn_it_on_and_suspended_clinics(auto):
    Organization.objects.filter(pk=auto["org"].pk).update(status=Organization.Status.SUSPENDED)
    assert run(5) == 0
    Organization.objects.filter(pk=auto["org"].pk).update(status=Organization.Status.ACTIVE)
    PayoutSettings.objects.update(auto_draft=False)
    assert run(5) == 0


def test_one_clinic_failing_does_not_stop_the_others(auto, monkeypatch):
    original = service._auto_draft
    stranger = make_user("fora3.repasse@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-repasse-3")
    broken = PayoutSettings.objects.create(organization=other, auto_draft=True)

    def flaky(pk, now):
        if pk == broken.pk:
            raise RuntimeError("falha fictícia")
        return original(pk, now)

    monkeypatch.setattr(service, "_auto_draft", flaky)
    assert run(5) == 1


@pytest.mark.parametrize("day", [0, 29, -1])
def test_draft_day_must_exist_in_every_month(team, day):
    assert api(team).patch(f"{RULES}settings/", {"draft_day": day}, format="json").status_code == 400
