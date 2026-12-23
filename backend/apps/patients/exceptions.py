from apps.core.public_errors import PublicError


class InvalidPatientState(PublicError, ValueError):
    """O cadastro já está no estado pedido."""
