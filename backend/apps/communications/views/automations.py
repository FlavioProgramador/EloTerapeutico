from django.db.models import Count, OuterRef, Q, Subquery
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.audit.models import AuditLog
from apps.organizations.services.tenant_context import ensure_request_organization

from ..models import (
    CommunicationAutomation,
    CommunicationAutomationRun,
    CommunicationChannelConfig,
)
from ..permissions import CanAccessCommunications, CanManageCommunicationAutomations
from ..serializers import (
    CommunicationAutomationRunSerializer,
    CommunicationAutomationSerializer,
)
from ..services import enforce_automation_creation, ensure_default_automations
from .common import _audit


class CommunicationAutomationViewSet(viewsets.ModelViewSet):
    permission_classes = [
        IsAuthenticated,
        CanAccessCommunications,
        CanManageCommunicationAutomations,
    ]
    serializer_class = CommunicationAutomationSerializer

    def _organization(self):
        organization, _ = ensure_request_organization(
            request=self.request,
            required=True,
        )
        return organization

    def get_queryset(self):
        # Última execução e falhas anotadas numa só consulta (antes eram duas
        # consultas extras por automação).
        last_run = CommunicationAutomationRun.objects.filter(
            automation=OuterRef("pk"),
        ).order_by("-started_at")
        return (
            CommunicationAutomation.objects.filter(
                organization=self._organization(),
            )
            .select_related("organization", "template", "owner")
            .annotate(
                annotated_last_run_at=Subquery(last_run.values("started_at")[:1]),
                annotated_last_run_status=Subquery(last_run.values("status")[:1]),
                annotated_last_run_reason=Subquery(last_run.values("skip_reason")[:1]),
                annotated_failures=Count(
                    "runs",
                    filter=Q(runs__status=CommunicationAutomationRun.Status.FAILED),
                ),
            )
            .order_by("name")
        )

    def list(self, request, *args, **kwargs):
        # As sugestões são instaladas no cadastro só quando a pessoa já tem uma
        # clínica; quem cria a clínica depois (onboarding) ficava sem nenhuma.
        # Como na tela de canais, a primeira abertura instala as sugestões,
        # todas desativadas.
        organization = self._organization()
        if not CommunicationAutomation.objects.filter(organization=organization).exists():
            ensure_default_automations(request.user, organization=organization)
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        enforce_automation_creation(self.request.user)
        serializer.save()
        _audit(
            self.request,
            AuditLog.Action.CREATE,
            serializer.instance,
            "communication_automation_created",
        )

    def perform_update(self, serializer):
        serializer.save()
        _audit(
            self.request,
            AuditLog.Action.UPDATE,
            serializer.instance,
            "communication_automation_updated",
        )

    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        automation = self.get_object()
        channel = CommunicationChannelConfig.objects.filter(
            organization=self._organization(),
            channel=automation.channel,
            is_active=True,
            connection_status=CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
        ).first()
        if channel is None:
            raise ValidationError(
                "Configure e ative o canal antes de habilitar esta automação."
            )
        automation.is_active = True
        automation.save(update_fields=["is_active", "updated_at"])
        _audit(
            request,
            AuditLog.Action.UPDATE,
            automation,
            "communication_automation_activated",
        )
        return Response(self.get_serializer(automation).data)

    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        automation = self.get_object()
        automation.is_active = False
        automation.save(update_fields=["is_active", "updated_at"])
        _audit(
            request,
            AuditLog.Action.UPDATE,
            automation,
            "communication_automation_deactivated",
        )
        return Response(self.get_serializer(automation).data)

    @action(detail=True, methods=["post"])
    def duplicate(self, request, pk=None):
        enforce_automation_creation(request.user)
        source = self.get_object()
        source.pk = None
        source.name = f"{source.name} (cópia)"
        source.is_active = False
        source.created_by = request.user
        source.updated_by = request.user
        source.save()
        copy = self.get_queryset().get(pk=source.pk)
        return Response(
            self.get_serializer(copy).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"], url_path="dry-run")
    def dry_run(self, request, pk=None):
        automation = self.get_object()
        channel_ready = CommunicationChannelConfig.objects.filter(
            organization=self._organization(),
            channel=automation.channel,
            is_active=True,
            connection_status=CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
        ).exists()
        return Response(
            {
                "would_send": bool(
                    channel_ready
                    and automation.template.is_active
                    and not automation.template.is_archived
                ),
                "channel_ready": channel_ready,
                "event_type": automation.event_type,
                "channel": automation.channel,
                "template": automation.template.name,
                "message": "Teste concluído sem criar ou enviar comunicação.",
            }
        )

    @action(detail=True, methods=["get"])
    def runs(self, request, pk=None):
        automation = self.get_object()
        return Response(
            CommunicationAutomationRunSerializer(
                automation.runs.all()[:100],
                many=True,
            ).data
        )
