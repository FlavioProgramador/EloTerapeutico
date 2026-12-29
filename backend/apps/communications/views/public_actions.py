from __future__ import annotations

import hashlib

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import FileResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.documents.services.signatures import final_pdf, open_for_signer, request_for_token
from apps.forms.services.answers import FormAnswerError

from ..models import PublicCommunicationActionToken
from ..services import handle_public_action, public_action_context, submit_public_form
from ..services.public_actions import (
    SIGNATURE_ACTIONS,
    document_download_token,
    handle_payment_action,
    handle_signature_action,
    handle_waitlist_action,
)
from .common import _rate_limit


class PublicCommunicationActionView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[type] = []

    def get(self, request, token, action=None):
        token_fingerprint = hashlib.sha256(token.encode()).hexdigest()[:16]
        _rate_limit(f"public-get:{token_fingerprint}", limit=20, window_seconds=300)
        if action == "document-download":
            document = getattr(document_download_token(token), "document", None)
            if document is None:
                return Response({"status": "invalid", "message": "Este link é inválido ou expirou."}, status=status.HTTP_404_NOT_FOUND)
            if document.status != document.Status.COMPLETED or not document.pdf_file:
                return Response({"status": "invalid", "message": "Este documento não está disponível."}, status=status.HTTP_404_NOT_FOUND)
            try:
                file_handle = final_pdf(document)
                file_handle.open("rb")
            except (FileNotFoundError, OSError):
                return Response({"status": "invalid", "message": "Este documento não está disponível."}, status=status.HTTP_404_NOT_FOUND)
            response = FileResponse(file_handle, as_attachment=True, filename=f"documento-{document.public_id}.pdf", content_type="application/pdf")
            response["Cache-Control"] = "private, no-store"
            response["X-Content-Type-Options"] = "nosniff"
            return response
        if action == "signature-document":
            return self._signature_document(token)
        payload = public_action_context(token)
        if payload is None:
            return Response({"status": "invalid", "message": "Este link é inválido ou expirou."}, status=status.HTTP_404_NOT_FOUND)
        if payload.get("purpose") == PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS:
            payload["download_url"] = f"/api/v1/public/communications/actions/{token}/document-download/"
        return Response(payload)

    @staticmethod
    def _signature_document(token):
        """O PDF a assinar, para ler no navegador; depois da assinatura, a versão final."""

        signature = request_for_token(PublicCommunicationActionToken.resolve(token))
        try:
            file_handle = open_for_signer(signature) if signature is not None else None
        except (FileNotFoundError, OSError):
            file_handle = None
        if signature is None or file_handle is None:
            return Response({"status": "invalid", "message": "Este documento não está disponível."}, status=status.HTTP_404_NOT_FOUND)
        response = FileResponse(file_handle, filename=f"documento-{signature.document.public_id}.pdf", content_type="application/pdf")
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def post(self, request, token, action):
        fingerprint = hashlib.sha256(token.encode()).hexdigest()[:16]
        if action == "payment-status":
            # Só consulta (a página confere sozinha enquanto o pagamento processa): cota própria,
            # para não esgotar a do "pagar" e das demais ações.
            _rate_limit(f"public-payment-status:{fingerprint}", limit=100, window_seconds=600)
        elif action in SIGNATURE_ACTIONS:
            # Corrigir um campo ou pedir outro código não pode bloquear a pessoa; o código tem limite próprio.
            _rate_limit(f"public-signature:{fingerprint}", limit=30, window_seconds=600)
        else:
            _rate_limit(f"public-post:{fingerprint}", limit=8, window_seconds=300)
        try:
            if action == "form-submit":
                answers = request.data.get("answers")
                if not isinstance(answers, dict):
                    raise DjangoValidationError("Respostas inválidas.")
                try:
                    payload = submit_public_form(token, answers)
                except FormAnswerError as exc:
                    # Diz qual pergunta corrigir; a mensagem não repete a resposta.
                    return Response(
                        {"status": "invalid", "message": exc.messages[0], "field": exc.field_id},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            elif action in {"accept-offer", "decline-offer"}:
                payload = handle_waitlist_action(token, action)
            elif action in SIGNATURE_ACTIONS:
                data = request.data if isinstance(request.data, dict) else {}
                try:
                    payload = handle_signature_action(token, action, data, request=request)
                except DjangoValidationError as exc:
                    # Mensagens já escritas para quem assina, com o campo a corrigir.
                    return Response(
                        {"status": "invalid", "message": " ".join(exc.messages), "field": getattr(exc, "field", "")},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            elif action in {"pay", "payment-status"}:
                try:
                    payload = handle_payment_action(token, action)
                except DjangoValidationError as exc:
                    # Mensagens já escritas para o paciente (sem detalhe técnico).
                    return Response({"status": "invalid", "message": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
            else:
                note = request.data.get("note") if isinstance(request.data, dict) else ""
                payload = handle_public_action(token, action, note=str(note or ""))
        except DjangoValidationError:
            return Response({"status": "invalid", "message": "Não foi possível concluir esta ação."}, status=status.HTTP_400_BAD_REQUEST)
        return Response(payload)
