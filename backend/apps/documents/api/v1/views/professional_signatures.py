"""Assinatura do próprio profissional na clínica ativa."""

from __future__ import annotations

from typing import Any, cast

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.documents.services import professional_signatures as service
from apps.documents.services.signature_ink import data_uri

from ..permissions import IsClinicalDocumentUser


class ProfessionalSignatureSerializer(serializers.Serializer):
    has_signature = serializers.BooleanField()
    image = serializers.CharField(allow_blank=True, help_text="Data URI do PNG.")
    updated_at = serializers.DateTimeField(allow_null=True)


class SignatureDrawingSerializer(serializers.Serializer):
    """Só para o contrato: os pontos são conferidos em ``signature_ink``. Aceita também ``file`` (multipart)."""

    strokes = serializers.ListField(child=serializers.ListField())
    width = serializers.FloatField()
    height = serializers.FloatField()


@extend_schema(tags=["documents"], responses=ProfessionalSignatureSerializer)
@method_decorator(ratelimit(key="user", rate="30/h", block=True, method="PUT"), name="put")
class MySignatureView(APIView):
    permission_classes = [IsClinicalDocumentUser]
    parser_classes = [JSONParser, MultiPartParser]

    @property
    def organization(self) -> Any:
        return cast(Any, self.request).organization

    def respond(self) -> Response:
        signature = service.signature_of(user=self.request.user, organization=self.organization)
        response = Response(
            {
                "has_signature": signature is not None,
                "image": data_uri(signature.image) if signature else "",
                "updated_at": signature.updated_at if signature else None,
            }
        )
        response["Cache-Control"] = "private, no-store"
        return response

    def get(self, request):
        return self.respond()

    @extend_schema(request=SignatureDrawingSerializer)
    def put(self, request):
        try:
            service.save_signature(
                actor=request.user,
                organization=self.organization,
                drawing=request.data,
                upload=request.FILES.get("file"),
                request=request,
            )
        except DjangoValidationError as exc:
            raise ValidationError({"detail": exc.messages[0]}) from exc
        return self.respond()

    def delete(self, request):
        service.remove_signature(actor=request.user, organization=self.organization, request=request)
        return self.respond()
