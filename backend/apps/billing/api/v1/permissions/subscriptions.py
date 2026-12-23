from rest_framework.permissions import BasePermission

from apps.billing.services.features import (
    get_current_subscription,
    is_subscription_usable,
)


class RequireActiveSubscription(BasePermission):
    message = "Assinatura ativa necessária para acessar este recurso."

    def has_permission(self, request, view):
        if not request.user or request.user.is_anonymous:
            return False
        if getattr(request.user, "is_superuser", False) or getattr(
            request.user,
            "is_admin_role",
            False,
        ):
            return True
        return is_subscription_usable(get_current_subscription(request.user))
