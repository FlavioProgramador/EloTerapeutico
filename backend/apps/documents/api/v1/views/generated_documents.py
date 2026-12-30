"""Views de documentos gerados."""

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import FileResponse
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.core.public_errors import public_message
from apps.documents.exceptions import DocumentDomainError
from apps.documents.filters import GeneratedDocumentFilter
from apps.documents.selectors import generated_documents_for_user, with_delivery
from apps.documents.services import (
    archive_document,
    cancel_document,
    cancel_signature,
    generate_pdf,
    issue_document_link,
    prepare_document_download,
    remove_or_archive_document,
    request_signature,
    send_document_by_email,
    send_documents_by_email,
)
from apps.organizations.services.tenant_context import ensure_request_organization

from ..permissions import IsClinicalDocumentUser
from ..serializers import (
    GeneratedDocumentCreateSerializer,
    GeneratedDocumentDetailSerializer,
    GeneratedDocumentDraftUpdateSerializer,
    GeneratedDocumentListSerializer,
    GenerateDocumentSerializer,
    SendEmailBatchSerializer,
    SignatureRequestSerializer,
)


class GeneratedDocumentViewSet(viewsets.ModelViewSet):
    permission_classes = [IsClinicalDocumentUser]
    lookup_field = "public_id"
    filterset_class = GeneratedDocumentFilter
    ordering_fields = ("created_at", "updated_at", "generated_at", "title")
    ordering = ("-created_at",)
    http_method_names = ("get", "post", "patch", "delete", "head", "options")

    def _organization(self):
        organization, _ = ensure_request_organization(
            request=self.request,
            required=True,
        )
        return organization

    def get_queryset(self):
        return with_delivery(
            generated_documents_for_user(
                user=self.request.user,
                organization=self._organization(),
            )
        )

    def get_serializer_class(self):
        if self.action == "create":
            return GeneratedDocumentCreateSerializer
        if self.action == "list":
            return GeneratedDocumentListSerializer
        if self.action in ("partial_update", "update"):
            return GeneratedDocumentDraftUpdateSerializer
        return GeneratedDocumentDetailSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        document = serializer.save()
        was_created = serializer.context.get("created", True)
        if was_created:
            log_access(
                request,
                AuditLog.Action.CREATE,
                obj=document,
                obj_repr=f"Documento gerado #{document.pk} criado como rascunho",
            )
        response_serializer = GeneratedDocumentDetailSerializer(
            document,
            context=self.get_serializer_context(),
        )
        return Response(
            response_serializer.data,
            status=status.HTTP_201_CREATED if was_created else status.HTTP_200_OK,
        )

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        document = serializer.save()
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Rascunho de documento #{document.pk} atualizado",
        )
        return Response(
            GeneratedDocumentDetailSerializer(
                document,
                context=self.get_serializer_context(),
            ).data
        )

    def destroy(self, request, *args, **kwargs):
        result = remove_or_archive_document(
            actor=request.user,
            document=self.get_object(),
        )
        if result.archived and result.document is not None:
            log_access(
                request,
                AuditLog.Action.UPDATE,
                obj=result.document,
                obj_repr=f"Documento #{result.object_id} arquivado",
            )
        else:
            log_access(
                request,
                AuditLog.Action.DELETE,
                obj_repr=f"Rascunho de documento #{result.object_id} excluído",
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(request=GenerateDocumentSerializer, responses=GeneratedDocumentDetailSerializer)
    @action(detail=True, methods=["post"])
    def generate(self, request, public_id=None):
        document = self.get_object()
        options = GenerateDocumentSerializer(data=request.data)
        options.is_valid(raise_exception=True)
        try:
            document = generate_pdf(
                document=document, actor=request.user, include_signature=options.validated_data["include_signature"]
            )
        except DocumentDomainError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
        log_access(
            request,
            AuditLog.Action.EXPORT,
            obj=document,
            obj_repr=f"PDF do documento #{document.pk} gerado"
            + (" com a assinatura do profissional" if document.professional_signed_at else ""),
        )
        return Response(
            GeneratedDocumentDetailSerializer(
                document,
                context=self.get_serializer_context(),
            ).data
        )

    @action(detail=True, methods=["get"])
    def download(self, request, public_id=None):
        document = self.get_object()
        try:
            download = prepare_document_download(
                actor=request.user,
                document=document,
            )
        except DocumentDomainError as exc:
            return Response(
                {"detail": public_message(exc)},
                status=status.HTTP_409_CONFLICT,
            )
        log_access(
            request,
            AuditLog.Action.EXPORT,
            obj=document,
            obj_repr=f"PDF do documento #{document.pk} baixado",
        )
        response = FileResponse(
            download.file,
            as_attachment=True,
            filename=download.filename,
            content_type=download.content_type,
        )
        response["Cache-Control"] = "private, no-store, max-age=0"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @action(detail=True, methods=["post"])
    def archive(self, request, public_id=None):
        document = archive_document(
            actor=request.user,
            document=self.get_object(),
        )
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Documento #{document.pk} arquivado",
        )
        return Response(
            GeneratedDocumentDetailSerializer(
                document,
                context=self.get_serializer_context(),
            ).data
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, public_id=None):
        try:
            document = cancel_document(
                actor=request.user,
                document=self.get_object(),
            )
        except DocumentDomainError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Documento #{document.pk} cancelado",
        )
        return Response(
            GeneratedDocumentDetailSerializer(
                document,
                context=self.get_serializer_context(),
            ).data
        )

    @method_decorator(ratelimit(key="user", rate="30/h", block=True, method="POST"))
    @action(detail=True, methods=["post"], url_path="send-email")
    def send_email(self, request, public_id=None):
        document = self.get_object()
        try:
            communication = send_document_by_email(actor=request.user, document=document)
        except (DocumentDomainError, DjangoPermissionDenied, DjangoValidationError) as exc:
            # Inclui o bloqueio por preferência de contato do paciente.
            return Response({"detail": public_message(exc)}, status=status.HTTP_409_CONFLICT)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Documento #{document.pk} enviado por e-mail ao paciente #{document.patient_id}",
        )
        return Response({"status": communication.status}, status=status.HTTP_202_ACCEPTED)

    @method_decorator(ratelimit(key="user", rate="20/h", block=True, method="POST"))
    @action(detail=False, methods=["post"], url_path="send-email-batch")
    def send_email_batch(self, request):
        """Manda a cada paciente, por e-mail, o link do seu documento (até 50 de uma vez)."""

        payload = SendEmailBatchSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        wanted = list(dict.fromkeys(payload.validated_data["public_ids"]))
        found = {document.public_id: document for document in self.get_queryset().filter(public_id__in=wanted)}
        documents = []
        for public_id in wanted:
            document = found.get(public_id)
            if document is not None:
                self.check_object_permissions(request, document)
                documents.append(document)
        result = send_documents_by_email(actor=request.user, documents=documents)
        for document in result["sent"]:
            log_access(
                request,
                AuditLog.Action.UPDATE,
                obj=document,
                obj_repr=f"Documento #{document.pk} enviado por e-mail ao paciente #{document.patient_id} (em lote)",
            )
        skipped = [
            {"public_id": str(document.public_id), "title": document.title, "reason": reason}
            for document, reason in result["skipped"]
        ]
        skipped += [
            {"public_id": str(public_id), "title": "", "reason": "Documento não encontrado."}
            for public_id in wanted
            if public_id not in found
        ]
        return Response(
            {"sent": [str(document.public_id) for document in result["sent"]], "skipped": skipped},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="share-link")
    def share_link(self, request, public_id=None):
        document = self.get_object()
        try:
            url = issue_document_link(actor=request.user, document=document)
        except DocumentDomainError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_409_CONFLICT)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Link do documento #{document.pk} gerado para o paciente #{document.patient_id}",
        )
        return Response(
            {"url": url, "hours": 72},
            headers={"Cache-Control": "no-store, private, max-age=0"},
        )

    @method_decorator(ratelimit(key="user", rate="30/h", block=True, method="POST"))
    @action(detail=True, methods=["post"], url_path="request-signature")
    def request_signature(self, request, public_id=None):
        """Pede a assinatura ao paciente ou ao responsável; com um pedido em aberto, renova o link."""

        payload = SignatureRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        document = self.get_object()
        try:
            result = request_signature(actor=request.user, document=document, **payload.validated_data)
        except (DocumentDomainError, DjangoPermissionDenied, DjangoValidationError) as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_409_CONFLICT)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Assinatura do documento #{document.pk} pedida",
        )
        return Response(result, headers={"Cache-Control": "no-store, private, max-age=0"})

    @action(detail=True, methods=["post"], url_path="cancel-signature")
    def cancel_signature(self, request, public_id=None):
        document = self.get_object()
        try:
            cancel_signature(actor=request.user, document=document)
        except DocumentDomainError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_409_CONFLICT)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=document,
            obj_repr=f"Pedido de assinatura do documento #{document.pk} cancelado",
        )
        return Response({"status": "canceled"})
