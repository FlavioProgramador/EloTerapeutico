"""Handler global e padronizado de exceções da API REST."""

from __future__ import annotations

import logging
import re
from collections.abc import Mapping, Sequence
from secrets import token_hex

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import OperationalError, ProgrammingError
from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import exception_handler

from apps.core.fields import UnreadableDataError
from apps.core.middleware import resolve_request_id

logger = logging.getLogger(__name__)

NOT_FOUND_MESSAGE = "O recurso solicitado não foi encontrado."
# Texto do ``get_object_or_404``: traz o nome do modelo consultado.
_DJANGO_NOT_FOUND = re.compile(r"^No .+ matches the given query\.$")


def _hide_model_name(exc):
    """Registro de outra clínica e registro inexistente dão a mesma resposta.

    Quem busca o objeto e depois confere o paciente respondia "No Patient..." no
    primeiro caso e "No TreatmentGoal..." no segundo, revelando que o id existe.
    """

    if isinstance(exc, Http404) and _DJANGO_NOT_FOUND.match(str(exc)):
        return NotFound(NOT_FOUND_MESSAGE)
    return exc


def _get_request_id(context) -> str:
    request = context.get("request") if isinstance(context, dict) else None
    if request is None:
        return token_hex(16)
    existing = str(getattr(request, "request_id", "")).strip()
    if existing:
        return existing
    return resolve_request_id(request)


def _secure_error_response(response: Response, request_id: str) -> Response:
    response["X-Request-ID"] = request_id
    response["Cache-Control"] = "private, no-store, max-age=0"
    response["Pragma"] = "no-cache"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def custom_exception_handler(exc, context):
    request_id = _get_request_id(context)
    exc = _hide_model_name(exc)
    response = exception_handler(exc, context)

    if response is not None:
        # Erros públicos podem levar dados para a interface (ex.: limite do plano).
        public_details = getattr(exc, "public_details", None)
        details = _normalize_api_details(public_details or response.data)
        response.data = {
            "error": {
                "code": _get_error_code(exc, response.status_code),
                "message": _get_error_message(exc, response, details),
                "details": details if isinstance(details, dict) else None,
            }
        }
        return _secure_error_response(response, request_id)

    if isinstance(exc, ValidationError):
        response = Response(
            {
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": _validation_error_message(exc),
                    "details": _validation_error_details(exc),
                }
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
        return _secure_error_response(response, request_id)

    if isinstance(exc, PermissionDenied):
        response = Response(
            {
                "error": {
                    "code": "PERMISSION_DENIED",
                    "message": "Você não tem permissão para realizar esta ação.",
                    "details": None,
                }
            },
            status=status.HTTP_403_FORBIDDEN,
        )
        return _secure_error_response(response, request_id)

    if isinstance(exc, Http404):
        response = Response(
            {
                "error": {
                    "code": "NOT_FOUND",
                    "message": NOT_FOUND_MESSAGE,
                    "details": None,
                }
            },
            status=status.HTTP_404_NOT_FOUND,
        )
        return _secure_error_response(response, request_id)

    if isinstance(exc, UnreadableDataError):
        response = Response(
            {
                "error": {
                    "code": "UNREADABLE_DATA",
                    "message": (
                        "Parte deste registro não pôde ser lida, então nada foi alterado para "
                        "preservar o texto original. Avise o suporte."
                    ),
                    "details": None,
                }
            },
            status=status.HTTP_409_CONFLICT,
        )
        return _secure_error_response(response, request_id)

    if isinstance(exc, (OperationalError, ProgrammingError)) and _is_communications_view(context):
        logger.error(
            "communications_database_not_ready type=%s view=%s",
            exc.__class__.__name__,
            _view_name(context),
            extra={
                "request_id": request_id,
                "exception_type": exc.__class__.__name__,
                "view": _view_name(context),
            },
        )
        response = Response(
            {
                "error": {
                    "code": "COMMUNICATIONS_DATABASE_NOT_READY",
                    "message": (
                        "O banco do módulo de Comunicações ainda não está disponível. "
                        "Aplique as migrations do backend e reinicie os serviços."
                    ),
                    "details": None,
                }
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
        return _secure_error_response(response, request_id)

    exception_type = exc.__class__.__name__
    view_name = _view_name(context)
    logger.error(
        "api_unhandled_exception type=%s view=%s",
        exception_type,
        view_name,
        extra={
            "request_id": request_id,
            "exception_type": exception_type,
            "view": view_name,
        },
    )
    response = Response(
        {
            "error": {
                "code": "INTERNAL_ERROR",
                "message": "Ocorreu um erro interno. Por favor, tente novamente.",
                "details": None,
            }
        },
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
    return _secure_error_response(response, request_id)


def _normalize_api_details(value):
    """Converte ErrorDetail e estruturas DRF em dados JSON simples e seguros."""

    if isinstance(value, Mapping):
        return {
            str(key): _normalize_api_details(item)
            for key, item in value.items()
        }
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return [_normalize_api_details(item) for item in value]
    if value is None or isinstance(value, (bool, int, float)):
        return value
    return str(value)


def _first_error_message(details) -> str | None:
    if isinstance(details, dict):
        for field, value in details.items():
            nested = _first_error_message(value)
            if nested:
                return nested if field in {"detail", "non_field_errors"} else f"{field}: {nested}"
    elif isinstance(details, list):
        for value in details:
            nested = _first_error_message(value)
            if nested:
                return nested
    elif isinstance(details, str) and details:
        return details
    return None


def _validation_error_message(exc: ValidationError) -> str:
    messages = getattr(exc, "messages", None)
    if messages:
        return str(messages[0])
    return "Os dados enviados são inválidos."


def _validation_error_details(exc: ValidationError) -> dict | None:
    """Normaliza erros Django sem expor representação interna da exceção."""

    message_dict = getattr(exc, "message_dict", None)
    if message_dict:
        return {
            str(field): [str(message) for message in messages]
            for field, messages in message_dict.items()
        }
    return None


def _view_name(context) -> str:
    view = context.get("view") if isinstance(context, dict) else None
    return view.__class__.__name__ if view is not None else "unknown"


def _is_communications_view(context) -> bool:
    view = context.get("view") if isinstance(context, dict) else None
    module = view.__class__.__module__ if view is not None else ""
    return module.startswith("apps.communications.")


def _get_error_code(exc, status_code: int) -> str:
    code_map = {
        400: "BAD_REQUEST",
        401: "UNAUTHORIZED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        409: "CONFLICT",
        429: "TOO_MANY_REQUESTS",
        500: "INTERNAL_ERROR",
    }
    code = getattr(exc, "default_code", None)
    return str(code).upper() if code else code_map.get(status_code, "API_ERROR")


def _get_error_message(exc, response: Response, details=None) -> str:
    detail = getattr(exc, "public_message", None) or getattr(exc, "detail", None)
    if isinstance(detail, str):
        return detail
    normalized = details if details is not None else _normalize_api_details(response.data)
    first = _first_error_message(normalized)
    return first or "A solicitação não pôde ser processada."
