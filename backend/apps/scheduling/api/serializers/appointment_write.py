# mypy: ignore-errors
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework import serializers

from apps.organizations.models import OrganizationMembership
from apps.organizations.selectors.clinic import get_clinic_profile, holidays_on
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, AppointmentRecurrence, PatientPackage, Room
from apps.scheduling.selectors.resources import rooms_for
from apps.scheduling.services import create_appointment, update_appointment
from apps.scheduling.services.catalogs import default_service_type
from apps.scheduling.services.recurrences import recurrence_dates
from apps.users.models import PracticeSettings, WorkingHours

User = get_user_model()


def _validation_detail(exc: DjangoValidationError):
    return getattr(exc, "message_dict", None) or getattr(exc, "messages", [str(exc)])


class TenantRelationQuerysetMixin:
    """Limita relações editáveis à organização resolvida na requisição."""

    def _scope_relation_fields(self):
        request = self.context.get("request")
        organization = getattr(request, "organization", None)
        membership = getattr(request, "organization_membership", None)
        if organization is None:
            empty_patient = Patient.objects.none()
            empty_room = Room.objects.none()
            empty_package = PatientPackage.objects.none()
            empty_user = User.objects.none()
            if "patient" in self.fields:
                self.fields["patient"].queryset = empty_patient
            if "participants" in self.fields:
                self.fields["participants"].queryset = empty_patient
            if "room" in self.fields:
                self.fields["room"].queryset = empty_room
            if "package" in self.fields:
                self.fields["package"].queryset = empty_package
            if "therapist" in self.fields:
                self.fields["therapist"].queryset = empty_user
            return

        patients = Patient.objects.filter(organization=organization, is_active=True)
        rooms = Room.objects.filter(organization=organization, is_active=True)
        packages = PatientPackage.objects.filter(organization=organization)
        therapist_ids = OrganizationMembership.objects.filter(
            organization=organization,
            status=OrganizationMembership.Status.ACTIVE,
            role__in=[
                OrganizationMembership.Role.OWNER,
                OrganizationMembership.Role.ADMIN,
                OrganizationMembership.Role.THERAPIST,
            ],
        ).values_list("user_id", flat=True)
        therapists = User.objects.filter(pk__in=therapist_ids, is_active=True)

        if membership and membership.role == OrganizationMembership.Role.THERAPIST:
            patients = patients.filter(therapist=request.user)
            rooms = rooms_for(request.user, rooms)
            packages = packages.filter(therapist=request.user)
            therapists = therapists.filter(pk=request.user.pk)

        if "patient" in self.fields:
            self.fields["patient"].queryset = patients
        if "participants" in self.fields:
            self.fields["participants"].queryset = patients
        if "room" in self.fields:
            self.fields["room"].queryset = rooms
        if "package" in self.fields:
            self.fields["package"].queryset = packages
        if "therapist" in self.fields:
            self.fields["therapist"].queryset = therapists


CONFIRMABLE_CONFLICTS = frozenset({"therapist", "patient", "room"})


class AppointmentValidationMixin(TenantRelationQuerysetMixin):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._scope_relation_fields()

    def _resolve_therapist(self, attrs):
        request = self.context["request"]
        membership = getattr(request, "organization_membership", None)
        patient = attrs.get("patient", getattr(self.instance, "patient", None))
        therapist = attrs.get("therapist", getattr(self.instance, "therapist", None))
        if membership and membership.role == OrganizationMembership.Role.THERAPIST:
            therapist = request.user
            attrs["therapist"] = therapist
        elif not therapist and patient:
            therapist = patient.therapist
            attrs["therapist"] = therapist
        if not therapist:
            raise serializers.ValidationError({"therapist": "Selecione um terapeuta válido."})
        return therapist

    @staticmethod
    def _conflict_message(conflicts) -> str:
        labels = {
            "therapist": "profissional",
            "patient": "paciente",
            "room": "sala",
            "block": "bloqueio de agenda",
        }
        active = [labels[key] for key, value in conflicts.items() if value]
        return f"Conflito de horário com: {', '.join(active)}." if active else ""

    def _check_alerts(
        self, *, organization, attrs, confirmed, therapist, patient, participants, start, end, room
    ) -> frozenset[str]:
        """Avisa conflitos e feriados juntos; devolve os conflitos liberados.

        Bloqueio de agenda nunca é liberado. O serviço confere de novo, com o cadeado.
        """

        allowed: frozenset[str] = frozenset()
        practice = PracticeSettings.objects.filter(user=therapist).first()
        if practice and practice.allow_overbooking:
            allowed = frozenset({"therapist"})
        if confirmed or not get_clinic_profile(organization).alert_conflicts:
            allowed = CONFIRMABLE_CONFLICTS
        conflicts = Appointment.conflict_details(
            therapist=therapist,
            patient=patient,
            start_time=start,
            end_time=end,
            room=room,
            participants=participants,
            exclude_id=getattr(self.instance, "pk", None),
        )
        pending = {key: value and key not in allowed for key, value in conflicts.items()}
        # Editar só as notas de uma sessão em feriado não volta a perguntar.
        moved = self.instance is None or start != self.instance.start_time
        holiday = "" if confirmed or not moved else self._holiday_message(organization, attrs, start)
        messages = [text for text in (self._conflict_message(pending), holiday) if text]
        if messages:
            detail = {"start_time": " ".join(messages)}
            if not pending["block"]:
                # A tela mostra o aviso e reenvia com ``confirm_alerts`` se a pessoa confirmar.
                detail["confirmation"] = "required"
            raise serializers.ValidationError(detail)
        return allowed

    @staticmethod
    def _holiday_message(organization, attrs, start) -> str:
        days = [timezone.localtime(start).date()]
        if attrs.get("is_recurring") and attrs.get("recurrence_frequency"):
            rule = AppointmentRecurrence(
                frequency=attrs["recurrence_frequency"],
                interval=attrs.get("recurrence_interval", 1),
                weekdays=attrs.get("recurrence_weekdays") or [],
                starts_on=days[0],
                ends_on=attrs.get("recurrence_ends_on"),
                max_occurrences=attrs.get("recurrence_max_occurrences")
                or (365 if attrs.get("recurrence_ends_on") else 12),
            )
            days = [*days, *recurrence_dates(rule)]
        found = [(day, row) for day, row in holidays_on(organization, days) if row.alert_on_booking]
        if not found:
            return ""
        names = ", ".join(f"{day:%d/%m/%Y} ({row.name})" for day, row in found[:5])
        extra = f" e mais {len(found) - 5}" if len(found) > 5 else ""
        return f"Cai em feriado: {names}{extra}."

    @staticmethod
    def _resolve_service_type(attrs, organization):
        """O cadastro define o código; só o código cai no cadastro padrão dele."""

        service_type = attrs.get("service_type")
        if service_type is not None:
            if service_type.organization_id != organization.pk:
                raise serializers.ValidationError({"service_type": "Tipo de atendimento inválido."})
            attrs["appointment_type"] = service_type.kind
        elif "appointment_type" in attrs:
            attrs["service_type"] = default_service_type(organization, attrs["appointment_type"])

    def _validate_business_rules(self, attrs):
        request = self.context["request"]
        organization = getattr(request, "organization", None)
        membership = getattr(request, "organization_membership", None)
        if organization is None or membership is None:
            raise serializers.ValidationError({"organization": "Selecione uma organização."})

        therapist = self._resolve_therapist(attrs)
        patient = attrs.get("patient", getattr(self.instance, "patient", None))
        participants = attrs.get("participants", [])
        start = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        room = attrs.get("room", getattr(self.instance, "room", None))
        package = attrs.get("package", getattr(self.instance, "package", None))
        modality = attrs.get(
            "modality",
            getattr(self.instance, "modality", Appointment.Modality.IN_PERSON),
        )

        if not patient or patient.deleted_at or not patient.is_active:
            raise serializers.ValidationError({"patient": "Selecione um paciente ativo."})
        if patient.organization_id != organization.pk:
            raise serializers.ValidationError({"patient": "O paciente pertence a outra organização."})
        if patient.therapist_id != therapist.id:
            raise serializers.ValidationError({"patient": "O paciente não pertence ao profissional selecionado."})
        if any(item.organization_id != organization.pk for item in participants):
            raise serializers.ValidationError({"participants": "Todos os participantes devem pertencer à organização."})
        if any(item.therapist_id != therapist.id for item in participants):
            raise serializers.ValidationError(
                {"participants": "Todos os participantes devem pertencer ao profissional."}
            )
        if room and room.organization_id != organization.pk:
            raise serializers.ValidationError({"room": "A sala pertence a outra organização."})
        if package and package.organization_id != organization.pk:
            raise serializers.ValidationError({"package": "O pacote pertence a outra organização."})
        if start and end and start >= end:
            raise serializers.ValidationError({"end_time": "O término deve ser posterior ao início."})
        if start and start < timezone.now() and membership.role != OrganizationMembership.Role.OWNER:
            raise serializers.ValidationError({"start_time": "Não é possível agendar no passado."})
        practice = PracticeSettings.objects.filter(user=therapist).first()
        if (
            start
            and practice
            and practice.minimum_booking_notice_hours
            and membership.role not in {OrganizationMembership.Role.OWNER, OrganizationMembership.Role.ADMIN}
            and start < timezone.now() + timedelta(hours=practice.minimum_booking_notice_hours)
        ):
            raise serializers.ValidationError(
                {"start_time": f"O agendamento exige {practice.minimum_booking_notice_hours}h de antecedência."}
            )
        self._resolve_service_type(attrs, organization)
        if modality == Appointment.Modality.ONLINE and room and not room.is_virtual:
            raise serializers.ValidationError({"room": "Consultas online não utilizam sala física."})
        if modality == Appointment.Modality.IN_PERSON and room and room.is_virtual:
            raise serializers.ValidationError({"room": "Sala virtual é só para sessões online."})
        if room and room.therapist_id not in (None, therapist.id):
            raise serializers.ValidationError({"room": "A sala não pertence ao profissional selecionado."})

        confirmed = attrs.pop("confirm_alerts", False)
        if start and end:
            attrs["allowed_conflicts"] = self._check_alerts(
                organization=organization,
                attrs=attrs,
                confirmed=confirmed,
                therapist=therapist,
                patient=patient,
                participants=participants,
                start=start,
                end=end,
                room=room,
            )
            self._validate_working_hours(therapist, start, end)
        return attrs

    @staticmethod
    def _validate_working_hours(therapist, start, end):
        working = WorkingHours.objects.filter(
            therapist=therapist,
            weekday=start.weekday(),
            is_active=True,
        ).first()
        if working and (start.time() < working.start_time or end.time() > working.end_time):
            raise serializers.ValidationError(
                {"start_time": f"Horário fora do expediente ({working.start_time:%H:%M}–{working.end_time:%H:%M})."}
            )


class AppointmentCreateSerializer(AppointmentValidationMixin, serializers.ModelSerializer):
    participants = serializers.PrimaryKeyRelatedField(queryset=Patient.objects.none(), many=True, required=False)
    therapist = serializers.PrimaryKeyRelatedField(queryset=User.objects.none(), required=False)
    room = serializers.PrimaryKeyRelatedField(queryset=Room.objects.none(), required=False, allow_null=True)
    confirm_alerts = serializers.BooleanField(write_only=True, required=False, default=False)
    package = serializers.PrimaryKeyRelatedField(
        queryset=PatientPackage.objects.none(), required=False, allow_null=True
    )
    send_whatsapp_reminder = serializers.BooleanField(write_only=True, default=False)
    recurrence_frequency = serializers.ChoiceField(
        choices=AppointmentRecurrence.Frequency.choices,
        write_only=True,
        required=False,
    )
    recurrence_interval = serializers.IntegerField(
        write_only=True, required=False, default=1, min_value=1, max_value=12
    )
    recurrence_weekdays = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=6),
        write_only=True,
        required=False,
        default=list,
    )
    recurrence_ends_on = serializers.DateField(write_only=True, required=False, allow_null=True)
    recurrence_max_occurrences = serializers.IntegerField(write_only=True, required=False, min_value=2, max_value=365)
    recurrence_conflict_strategy = serializers.ChoiceField(
        choices=["error", "skip"],
        write_only=True,
        required=False,
        default="error",
    )

    class Meta:
        model = Appointment
        fields = [
            "patient",
            "participants",
            "therapist",
            "start_time",
            "end_time",
            "modality",
            "appointment_type",
            "service_type",
            "room",
            "session_value",
            "notes",
            "confirm_alerts",
            "package",
            "is_recurring",
            "send_whatsapp_reminder",
            "recurrence_frequency",
            "recurrence_interval",
            "recurrence_weekdays",
            "recurrence_ends_on",
            "recurrence_max_occurrences",
            "recurrence_conflict_strategy",
        ]

    def validate(self, attrs):
        attrs = self._validate_business_rules(attrs)
        if attrs.get("session_value", Decimal("0")) < 0:
            raise serializers.ValidationError({"session_value": "O valor não pode ser negativo."})
        if attrs.get("is_recurring"):
            self._validate_recurrence(attrs)
        package = attrs.get("package")
        if package and not package.can_consume():
            raise serializers.ValidationError({"package": "O pacote está sem saldo, expirado ou inativo."})
        return attrs

    @staticmethod
    def _validate_recurrence(attrs):
        frequency = attrs.get("recurrence_frequency")
        if not frequency:
            raise serializers.ValidationError({"recurrence_frequency": "Informe a frequência."})
        local_start = timezone.localtime(attrs["start_time"])
        weekdays = sorted(set(attrs.get("recurrence_weekdays") or []))
        if frequency == AppointmentRecurrence.Frequency.CUSTOM:
            if not weekdays:
                raise serializers.ValidationError({"recurrence_weekdays": "Escolha ao menos um dia da semana."})
            if local_start.weekday() not in weekdays:
                raise serializers.ValidationError({"recurrence_weekdays": "Inclua o dia da semana da primeira sessão."})
        attrs["recurrence_weekdays"] = weekdays
        ends_on = attrs.get("recurrence_ends_on")
        if ends_on:
            if ends_on < local_start.date():
                raise serializers.ValidationError(
                    {"recurrence_ends_on": "O término deve ser na data da primeira sessão ou depois."}
                )
            if ends_on > local_start.date() + timedelta(days=366):
                raise serializers.ValidationError({"recurrence_ends_on": "A série pode durar no máximo um ano."})
        elif not attrs.get("recurrence_max_occurrences"):
            raise serializers.ValidationError(
                {"recurrence_max_occurrences": "Informe a quantidade de sessões ou a data de término."}
            )

    def create(self, validated_data):
        validated_data["organization"] = self.context["request"].organization
        try:
            return create_appointment(actor=self.context["request"].user, validated_data=validated_data)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(_validation_detail(exc)) from exc


class AppointmentUpdateSerializer(AppointmentValidationMixin, serializers.ModelSerializer):
    participants = serializers.PrimaryKeyRelatedField(queryset=Patient.objects.none(), many=True, required=False)
    therapist = serializers.PrimaryKeyRelatedField(queryset=User.objects.none(), required=False)
    room = serializers.PrimaryKeyRelatedField(queryset=Room.objects.none(), required=False, allow_null=True)
    confirm_alerts = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = Appointment
        fields = [
            "patient",
            "participants",
            "therapist",
            "start_time",
            "end_time",
            "modality",
            "appointment_type",
            "service_type",
            "room",
            "session_value",
            "notes",
            "confirm_alerts",
        ]

    def validate(self, attrs):
        return self._validate_business_rules(attrs)

    def update(self, instance, validated_data):
        try:
            return update_appointment(
                actor=self.context["request"].user,
                appointment=instance,
                validated_data=validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(_validation_detail(exc)) from exc


class AppointmentStatusUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Appointment
        fields = ["status", "cancellation_reason"]

    def validate(self, attrs):
        status_value = attrs.get("status")
        if status_value == Appointment.Status.CANCELLED and not attrs.get("cancellation_reason", "").strip():
            raise serializers.ValidationError({"cancellation_reason": "Informe o motivo do cancelamento."})
        if self.instance.status in {Appointment.Status.COMPLETED, Appointment.Status.MISSED}:
            raise serializers.ValidationError(
                {"status": "Uma sessão finalizada não pode voltar para um estado anterior."}
            )
        return attrs
