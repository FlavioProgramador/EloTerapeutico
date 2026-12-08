"""Rascunho de evolução com IA e a chave da clínica que o libera."""

from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.assistant.services.assistant import AssistantInputError, plan_allows
from apps.assistant.services.evolution_draft import (
    build_evolution_draft,
    clinical_drafts_enabled,
    may_manage_clinical_drafts,
    set_clinical_drafts,
)
from apps.assistant.services.providers import AssistantProviderError, AssistantUnavailable, provider_config
from apps.audit.services import log_access
from apps.core.public_errors import public_message
from apps.patients.models import Patient
from apps.patients.services.access_control import can_access_clinical_record, patient_access_q

from .views import CanUseAssistant, _tenant


def _rate(group, request) -> str:
    return getattr(settings, "ASSISTANT_RATE_LIMIT", "30/h")


class ClinicalDraftsSettingView(APIView):
    """Estado da chave e, para o dono, ligar ou desligar."""

    permission_classes = [CanUseAssistant]

    def _state(self, request):
        organization, membership = _tenant(request)
        return {
            "enabled": clinical_drafts_enabled(organization),
            "can_manage": may_manage_clinical_drafts(membership),
            "available": provider_config() is not None and plan_allows(request.user),
        }

    def get(self, request):
        return Response(self._state(request))

    def patch(self, request):
        organization, membership = _tenant(request)
        if organization is None or not may_manage_clinical_drafts(membership):
            return Response(
                {"detail": "Só o dono da clínica pode mudar esta configuração."},
                status=status.HTTP_403_FORBIDDEN,
            )
        enabled = request.data.get("enabled")
        if not isinstance(enabled, bool):
            return Response({"detail": "Informe se o recurso fica ligado."}, status=status.HTTP_400_BAD_REQUEST)
        set_clinical_drafts(organization=organization, enabled=enabled)
        log_access(
            request,
            "UPDATE",
            organization,
            "Rascunho de evolução com IA " + ("ligado" if enabled else "desligado"),
            metadata={"setting": "ai_clinical_drafts_enabled", "enabled": enabled},
        )
        return Response(self._state(request))


@method_decorator(ratelimit(key="user", rate=_rate, method="POST", block=False), name="post")
class EvolutionDraftView(APIView):
    """Organiza as anotações da sessão num rascunho. Nada é salvo."""

    permission_classes = [CanUseAssistant]

    def post(self, request):
        if getattr(request, "limited", False):
            return Response(
                {"detail": "Você usou a Lia muitas vezes seguidas. Tente em alguns minutos."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        organization, membership = _tenant(request)
        if not clinical_drafts_enabled(organization):
            return Response(
                {
                    "detail": "O rascunho de evolução com IA está desligado nesta clínica.",
                    "code": "CLINICAL_DRAFTS_DISABLED",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        if not plan_allows(request.user):
            return Response(
                {"detail": "A Lia faz parte dos planos com IA.", "code": "ASSISTANT_PLAN_REQUIRED"},
                status=status.HTTP_403_FORBIDDEN,
            )
        patient = get_object_or_404(
            Patient.objects.filter(patient_access_q(request.user, membership=membership), organization=organization),
            pk=request.data.get("patient") if str(request.data.get("patient") or "").isdigit() else 0,
        )
        if not can_access_clinical_record(request.user, patient, membership=membership, capability="records.create"):
            return Response(
                {"detail": "Você não tem permissão para escrever no prontuário deste paciente."},
                status=status.HTTP_403_FORBIDDEN,
            )
        notes = request.data.get("notes")
        try:
            result = build_evolution_draft(
                notes=notes if isinstance(notes, str) else "",
                patient=patient,
                user=request.user,
                organization=organization,
                membership=membership,
            )
        except AssistantInputError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except AssistantUnavailable as exc:
            return Response(
                {"detail": public_message(exc), "code": "ASSISTANT_NOT_CONFIGURED"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except AssistantProviderError as exc:
            return Response(
                {"detail": public_message(exc)},
                status=status.HTTP_429_TOO_MANY_REQUESTS if exc.rate_limited else status.HTTP_502_BAD_GATEWAY,
            )
        # Registra que anotações deste paciente saíram para o provedor de IA,
        # sem o conteúdo.
        log_access(
            request,
            "EXPORT",
            patient,
            "Anotações enviadas para rascunho de evolução com IA",
            metadata={"feature": "ai_evolution_draft", "redactions": result["redactions"]},
        )
        return Response({**result, "review_required": True})
