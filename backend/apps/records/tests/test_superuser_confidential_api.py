"""Superusuário não recebe acesso confidencial automático pela API de prontuários."""

from datetime import timedelta

import pytest
from django.contrib.auth.models import Group, Permission
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.records.selectors.evolutions import evolutions_visible_to
from apps.records.treatment_models import TreatmentGoal
from apps.users.models import User

pytestmark = [pytest.mark.django_db, pytest.mark.security]

BASE = "/api/v1/records"


@pytest.fixture
def author():
    return User.objects.create_user(
        email="autor.confidencial@example.test",
        full_name="Autor Fictício",
        role=User.Role.THERAPIST,
    )


@pytest.fixture
def superuser():
    return User.objects.create_superuser(
        email="super.confidencial@example.test",
        password=None,
        full_name="Superusuário Fictício",
        role=User.Role.ADMIN,
    )


@pytest.fixture
def patient(author):
    return Patient.objects.create(full_name="Paciente Fictício", therapist=author, status=Patient.Status.ACTIVE)


@pytest.fixture
def common(author, patient):
    return Evolution.objects.create(
        patient=patient,
        created_by=author,
        session_date=timezone.localdate() - timedelta(days=1),
        content="Evolução comum fictícia",
    )


@pytest.fixture
def confidential(author, patient):
    return Evolution.objects.create(
        patient=patient,
        created_by=author,
        session_date=timezone.localdate(),
        content="Evolução confidencial fictícia",
        is_confidential=True,
    )


@pytest.fixture
def goal(author, patient, common, confidential):
    goal = TreatmentGoal.objects.create(patient=patient, title="Meta fictícia", created_by=author)
    goal.evolutions.set([common, confidential])
    return goal


def client_for(user):
    # Recarrega o usuário para não reaproveitar o cache de permissões.
    client = APIClient()
    client.force_authenticate(User.objects.get(pk=user.pk))
    return client


def grant(target, codename):
    target.add(Permission.objects.get(content_type__app_label="records", codename=codename))


def listed_ids(client, url):
    response = client.get(url)
    assert response.status_code == 200, response.data
    return {item["id"] for item in response.data["results"]}


def list_urls(patient):
    return [f"{BASE}/patients/{patient.pk}/clinical-evolutions/", f"{BASE}/evolutions/?patient={patient.pk}"]


def test_superuser_with_membership_does_not_list_foreign_confidential(superuser, patient, common, confidential):
    client = client_for(superuser)

    for url in list_urls(patient):
        assert listed_ids(client, url) == {common.pk}, url


def test_superuser_with_membership_cannot_open_foreign_confidential(superuser, common, confidential):
    client = client_for(superuser)

    assert client.get(f"{BASE}/clinical-evolutions/{common.pk}/").status_code == 200
    assert client.get(f"{BASE}/evolutions/{common.pk}/").status_code == 200
    assert client.get(f"{BASE}/clinical-evolutions/{confidential.pk}/").status_code == 403
    assert client.get(f"{BASE}/evolutions/{confidential.pk}/").status_code == 404


def test_superuser_does_not_see_foreign_confidential_in_goals(superuser, patient, goal, common):
    client = client_for(superuser)

    detail = client.get(f"{BASE}/goals/{goal.pk}/")
    listing = client.get(f"{BASE}/patients/{patient.pk}/goals/")

    assert detail.data["evolutions"] == [common.pk]
    assert [item["evolutions"] for item in listing.data] == [[common.pk]]


def test_superuser_cannot_link_foreign_confidential_to_goal(superuser, patient, confidential):
    response = client_for(superuser).post(
        f"{BASE}/patients/{patient.pk}/goals/",
        {"title": "Meta fictícia", "evolutions": [confidential.pk]},
        format="json",
    )

    assert response.status_code == 400
    assert not TreatmentGoal.objects.exists()


def test_selector_hides_foreign_confidential_from_superuser(superuser, common, confidential):
    assert list(evolutions_visible_to(superuser, Evolution.objects.all())) == [common]


@pytest.mark.parametrize("via_group", [False, True], ids=["usuario", "grupo"])
def test_explicit_permission_keeps_access(superuser, patient, goal, common, confidential, via_group):
    if via_group:
        group = Group.objects.create(name="Grupo clínico fictício")
        grant(group.permissions, "view_confidential_evolution")
        superuser.groups.add(group)
    else:
        grant(superuser.user_permissions, "view_confidential_evolution")
    client = client_for(superuser)

    for url in list_urls(patient):
        assert listed_ids(client, url) == {common.pk, confidential.pk}, url
    assert client.get(f"{BASE}/clinical-evolutions/{confidential.pk}/").status_code == 200
    assert client.get(f"{BASE}/evolutions/{confidential.pk}/").status_code == 200
    assert set(client.get(f"{BASE}/goals/{goal.pk}/").data["evolutions"]) == {common.pk, confidential.pk}


def test_author_keeps_access(author, patient, goal, common, confidential):
    client = client_for(author)

    for url in list_urls(patient):
        assert listed_ids(client, url) == {common.pk, confidential.pk}, url
    assert client.get(f"{BASE}/clinical-evolutions/{confidential.pk}/").status_code == 200
    assert client.get(f"{BASE}/evolutions/{confidential.pk}/").status_code == 200
    assert set(client.get(f"{BASE}/goals/{goal.pk}/").data["evolutions"]) == {common.pk, confidential.pk}


def test_goal_list_checks_permission_once(superuser, author, patient, goal, common):
    client = client_for(superuser)
    url = f"{BASE}/patients/{patient.pk}/goals/"
    client.get(url)

    with CaptureQueriesContext(connection) as one_goal:
        client.get(url)
    for index in range(3):
        extra = TreatmentGoal.objects.create(patient=patient, title=f"Meta fictícia {index}", created_by=author)
        extra.evolutions.set([common])
    with CaptureQueriesContext(connection) as many_goals:
        client.get(url)

    assert len(many_goals) == len(one_goal)
