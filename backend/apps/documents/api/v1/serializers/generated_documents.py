# mypy: ignore-errors
"""Serializers de documentos gerados."""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.core.public_errors import public_message
from apps.documents.exceptions import DocumentDomainError
from apps.documents.models import DocumentSignatureRequest, GeneratedDocument
from apps.documents.selectors import get_accessible_patient, get_owned_template, get_patient_appointment
from apps.documents.services import create_generated_document, update_document_draft
from apps.documents.services.delivery import BATCH_LIMIT
from apps.documents.services.placeholders import validate_template_content


class GeneratedDocumentCreateSerializer(serializers.Serializer):
    template_public_id = serializers.UUIDField()
    patient_id = serializers.IntegerField(min_value=1)
    title = serializers.CharField(required=False, allow_blank=True, max_length=200)
    local_emissao = serializers.CharField(required=False, allow_blank=True, max_length=160)
    appointment_id = serializers.IntegerField(required=False, min_value=1)

    def validate(self, attrs):
        request = self.context["request"]
        organization = getattr(request, "organization", None)
        if organization is None:
            raise serializers.ValidationError(
                {"organization": "Selecione uma organização."}
            )
        template = get_owned_template(
            owner=request.user,
            organization=organization,
            public_id=attrs["template_public_id"],
        )
        if not template:
            raise serializers.ValidationError(
                {"template_public_id": "Template não autorizado."}
            )
        patient = get_accessible_patient(
            owner=request.user,
            organization=organization,
            patient_id=attrs["patient_id"],
        )
        if not patient:
            raise serializers.ValidationError(
                {"patient_id": "Paciente não autorizado."}
            )
        attrs["template"] = template
        attrs["patient"] = patient
        attrs["appointment"] = None
        if attrs.get("appointment_id"):
            attrs["appointment"] = get_patient_appointment(patient=patient, appointment_id=attrs["appointment_id"])
            if attrs["appointment"] is None:
                raise serializers.ValidationError({"appointment_id": "Sessão não encontrada para este paciente."})
        return attrs

    def create(self, validated_data):
        request = self.context["request"]
        try:
            result = create_generated_document(
                actor=request.user,
                patient=validated_data["patient"],
                template=validated_data["template"],
                title=validated_data.get("title", ""),
                local_emissao=validated_data.get("local_emissao", ""),
                idempotency_key=request.headers.get("Idempotency-Key"),
                appointment=validated_data["appointment"],
            )
        except DocumentDomainError as exc:
            raise serializers.ValidationError(public_message(exc)) from exc
        self.context["created"] = result.created
        return result.document


class GenerateDocumentSerializer(serializers.Serializer):
    include_signature = serializers.BooleanField(
        default=False, help_text="Inclui a assinatura cadastrada. Só vale para o profissional do documento."
    )


class SignatureRequestSerializer(serializers.Serializer):
    signer = serializers.ChoiceField(choices=DocumentSignatureRequest.SignerRole.choices, required=False)
    send_email = serializers.BooleanField(default=False)


class DocumentSignatureSerializer(serializers.ModelSerializer):
    status = serializers.CharField(source="state", read_only=True)
    signer_name = serializers.SerializerMethodField()

    class Meta:
        model = DocumentSignatureRequest
        fields = (
            "status", "signer_role", "signer_name", "created_at", "expires_at", "signed_at", "declined_at",
            "decline_reason",
        )
        read_only_fields = fields

    def get_signer_name(self, obj) -> str:
        return obj.signed_name or obj.signer_name


class GeneratedDocumentListSerializer(serializers.ModelSerializer):
    public_id = serializers.UUIDField(read_only=True)
    patient_name = serializers.CharField(source="patient.display_name", read_only=True)
    professional_name = serializers.CharField(
        source="professional.full_name",
        read_only=True,
    )
    document_type_display = serializers.CharField(
        source="get_document_type_display",
        read_only=True,
    )
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    download_url = serializers.SerializerMethodField()
    # Anotados por ``with_delivery``: quando o link saiu por último e quando o paciente baixou.
    shared_at = serializers.SerializerMethodField()
    downloaded_at = serializers.SerializerMethodField()
    link_expired = serializers.SerializerMethodField()
    signature = serializers.SerializerMethodField()
    can_include_signature = serializers.SerializerMethodField()

    class Meta:
        model = GeneratedDocument
        fields = (
            "public_id",
            "document_number",
            "title",
            "patient",
            "patient_name",
            "professional_name",
            "document_type",
            "document_type_display",
            "category",
            "status",
            "status_display",
            "generated_at",
            "created_at",
            "updated_at",
            "download_url",
            "shared_at",
            "downloaded_at",
            "link_expired",
            "signature",
            "can_include_signature",
            "appointment",
        )
        read_only_fields = fields

    def _moment(self, obj, name):
        value = getattr(obj, name, None)
        return serializers.DateTimeField().to_representation(value) if value else None

    def get_shared_at(self, obj):
        return self._moment(obj, "shared_at")

    def get_downloaded_at(self, obj):
        return self._moment(obj, "downloaded_at")

    def get_link_expired(self, obj):
        expires_at = getattr(obj, "link_expires_at", None)
        return bool(expires_at and expires_at <= timezone.now())

    @extend_schema_field(DocumentSignatureSerializer(allow_null=True))
    def get_signature(self, obj):
        """Último pedido de assinatura; o cancelado não aparece."""

        requests = [item for item in obj.signature_requests.all() if item.status != item.Status.CANCELED]
        return DocumentSignatureSerializer(max(requests, key=lambda item: item.pk)).data if requests else None

    def get_can_include_signature(self, obj) -> bool:
        """Quem está vendo é o profissional do documento, e o modelo tem o bloco dele."""

        request = self.context.get("request")
        return bool(
            request
            and obj.include_professional_identification_snapshot
            and obj.professional_id == getattr(request.user, "pk", None)
        )

    def get_download_url(self, obj):
        if obj.status != GeneratedDocument.Status.COMPLETED or not obj.pdf_file:
            return None
        return f"/api/v1/documents/generated/{obj.public_id}/download/"


class GeneratedDocumentDetailSerializer(GeneratedDocumentListSerializer):
    template_public_id = serializers.UUIDField(
        source="template.public_id",
        read_only=True,
        allow_null=True,
    )
    template_name = serializers.CharField(
        source="template_name_snapshot",
        read_only=True,
    )
    content = serializers.CharField(source="rendered_content", read_only=True)

    class Meta(GeneratedDocumentListSerializer.Meta):
        fields = GeneratedDocumentListSerializer.Meta.fields + (
            "template_public_id",
            "template_name",
            "template_version_snapshot",
            "content",
            "include_professional_identification_snapshot",
            "include_clinic_identification_snapshot",
            "requires_signature_snapshot",
            "pdf_hash",
            "signature_hash",
            "professional_registration_snapshot",
            "signed_at",
            "professional_signed_at",
            "failure_reason",
            "archived_at",
        )
        read_only_fields = fields


class GeneratedDocumentDraftUpdateSerializer(serializers.ModelSerializer):
    draft_content = serializers.CharField(
        source="template_content_snapshot",
        required=False,
    )

    class Meta:
        model = GeneratedDocument
        fields = ("title", "draft_content")

    def validate(self, attrs):
        if self.instance.status != GeneratedDocument.Status.DRAFT:
            raise serializers.ValidationError(
                "Somente documentos em rascunho podem ser editados."
            )
        return attrs

    def validate_draft_content(self, value: str) -> str:
        try:
            return validate_template_content(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages[0]) from exc

    def update(self, instance, validated_data):
        try:
            return update_document_draft(
                actor=self.context["request"].user,
                document=instance,
                validated_data=validated_data,
            )
        except DocumentDomainError as exc:
            raise serializers.ValidationError(public_message(exc)) from exc


class SendEmailBatchSerializer(serializers.Serializer):
    public_ids = serializers.ListField(
        child=serializers.UUIDField(),
        min_length=1,
        max_length=BATCH_LIMIT,
        error_messages={"max_length": f"Envie no máximo {BATCH_LIMIT} documentos de uma vez."},
    )
