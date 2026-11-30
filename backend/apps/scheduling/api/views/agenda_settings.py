"""Configuração da Agenda do usuário autenticado (expediente, sessões e visual)."""

from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.scheduling.api.v1.permissions import SchedulingAccessPermission
from apps.scheduling.models import AgendaPreferences
from apps.scheduling.services import get_agenda_settings, update_agenda_settings
from apps.scheduling.services.agenda_settings import clinic_agenda


class WorkingDaySerializer(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    start_time = serializers.TimeField(format="%H:%M")
    end_time = serializers.TimeField(format="%H:%M")
    is_active = serializers.BooleanField(default=True)

    def validate(self, attrs):
        if attrs["is_active"] and attrs["start_time"] >= attrs["end_time"]:
            raise serializers.ValidationError("O início do atendimento deve ser antes do fim.")
        if not attrs["is_active"] and attrs["start_time"] >= attrs["end_time"]:
            # Dia desligado com horário incoerente: guarda um intervalo válido.
            attrs["end_time"] = attrs["start_time"].replace(hour=min(attrs["start_time"].hour + 1, 23))
        return attrs


class AgendaPreferencesSerializer(serializers.Serializer):
    default_view = serializers.ChoiceField(choices=AgendaPreferences.View.choices, required=False)
    week_starts_on = serializers.ChoiceField(choices=AgendaPreferences.WeekStart.choices, required=False)
    day_start_hour = serializers.IntegerField(min_value=0, max_value=23, required=False)
    day_end_hour = serializers.IntegerField(min_value=1, max_value=24, required=False)
    show_cancelled = serializers.BooleanField(required=False)
    hide_past = serializers.BooleanField(required=False)
    compact = serializers.BooleanField(required=False)


class AgendaSettingsSerializer(serializers.Serializer):
    working_hours = WorkingDaySerializer(many=True, required=False)
    session_duration = serializers.IntegerField(min_value=15, max_value=240, required=False)
    interval_minutes = serializers.IntegerField(min_value=0, max_value=180, required=False)
    minimum_notice_hours = serializers.IntegerField(min_value=0, max_value=720, required=False)
    reminders_enabled = serializers.BooleanField(required=False)
    reminder_minutes = serializers.IntegerField(min_value=30, max_value=43200, required=False)
    preferences = AgendaPreferencesSerializer(required=False)

    def validate_working_hours(self, value):
        weekdays = [item["weekday"] for item in value]
        if len(weekdays) != len(set(weekdays)):
            raise serializers.ValidationError("Cada dia da semana só pode aparecer uma vez.")
        return value

    def validate(self, attrs):
        preferences = attrs.get("preferences")
        if preferences and ("day_start_hour" in preferences or "day_end_hour" in preferences):
            current = self.context["current"]["preferences"]
            start = preferences.get("day_start_hour", current["day_start_hour"])
            end = preferences.get("day_end_hour", current["day_end_hour"])
            if end <= start:
                raise serializers.ValidationError(
                    {"preferences": {"day_end_hour": "O fim da faixa visível deve ser depois do início."}}
                )
        return attrs


def _serialize(data: dict, request) -> dict:
    return {
        **data,
        "clinic": clinic_agenda(request.organization) if getattr(request, "organization", None) else None,
        "working_hours": [
            {**item, "start_time": item["start_time"].strftime("%H:%M"), "end_time": item["end_time"].strftime("%H:%M")}
            for item in data["working_hours"]
        ],
    }


class AgendaSettingsView(APIView):
    """GET devolve a configuração; PATCH/PUT grava só o que for enviado."""

    permission_classes = [SchedulingAccessPermission]

    def get(self, request):
        return Response(_serialize(get_agenda_settings(request.user), request))

    def patch(self, request):
        current = get_agenda_settings(request.user)
        serializer = AgendaSettingsSerializer(data=request.data, context={"request": request, "current": current})
        serializer.is_valid(raise_exception=True)
        data = update_agenda_settings(user=request.user, data=serializer.validated_data)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj_repr=f"Configuração da agenda do usuário #{request.user.pk}",
        )
        return Response(_serialize(data, request))

    put = patch
