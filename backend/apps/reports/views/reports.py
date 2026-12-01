"""Views HTTP dos relatórios analíticos."""

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.services.tenant_context import ensure_request_organization
from apps.reports.permissions import CanViewReports
from apps.reports.services import (
    appointments_report,
    financial_report,
    indicators_report,
    online_scheduling_report,
    overview_report,
    patients_report,
)

INVALID_PERIOD_RESPONSE = {
    "detail": "Periodo invalido. Confira a data inicial e a data final informadas."
}


class BaseReportView(APIView):
    permission_classes = [IsAuthenticated, CanViewReports]

    def build_response(self, request, builder):
        organization, _ = ensure_request_organization(
            request=request,
            required=True,
        )
        try:
            return Response(
                builder(
                    request.user,
                    request.query_params,
                    organization=organization,
                )
            )
        except ValueError:
            return Response(
                INVALID_PERIOD_RESPONSE,
                status=status.HTTP_400_BAD_REQUEST,
            )


class AppointmentsReportView(BaseReportView):
    def get(self, request):
        return self.build_response(request, appointments_report)


class PatientsReportView(BaseReportView):
    def get(self, request):
        return self.build_response(request, patients_report)


class FinancialReportView(BaseReportView):
    def get(self, request):
        return self.build_response(request, financial_report)


class OnlineSchedulingReportView(BaseReportView):
    def get(self, request):
        return self.build_response(request, online_scheduling_report)


class IndicatorsReportView(BaseReportView):
    """Painel de indicadores: mês escolhido x anterior, por profissional e tendência."""

    def get(self, request):
        return self.build_response(request, indicators_report)


class OverviewReportView(APIView):
    """Visão geral do painel inicial.

    Qualquer membro ativo abre o painel; cada seção (agenda, financeiro,
    formulários, plano) é incluída só para papéis com a capacidade correspondente.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        organization, membership = ensure_request_organization(request=request, required=True)
        if membership is None or not membership.is_active:
            return Response(
                {"detail": "Você não possui acesso a esta organização."},
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response(
            overview_report(
                request.user,
                request.query_params,
                organization=organization,
                membership=membership,
            )
        )
