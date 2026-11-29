from __future__ import annotations

from rest_framework import serializers

from apps.billing.models import PlanPrice


class PlanRegistrationSerializer(serializers.Serializer):
    access_mode = serializers.ChoiceField(
        choices=("TRIAL", "PAID"),
        default="TRIAL",
    )
    plan = serializers.SlugField(required=False, allow_blank=True)
    plan_slug = serializers.SlugField(required=False, allow_blank=True)
    plan_price_id = serializers.IntegerField(required=False)
    plan_price_slug = serializers.SlugField(required=False, allow_blank=True)
    billing_cycle = serializers.ChoiceField(
        choices=("MONTHLY", "YEARLY"),
        required=False,
    )
    payment_mode = serializers.ChoiceField(
        choices=("RECURRING", "ONE_TIME", "INSTALLMENT"),
        required=False,
    )

    email = serializers.EmailField()
    full_name = serializers.CharField(max_length=255)
    password = serializers.CharField(write_only=True, required=False)
    password_confirm = serializers.CharField(write_only=True, required=False)
    # Preenchido só pelo BFF, a partir de um cookie HttpOnly, no cadastro com
    # Google ou Microsoft. Vem assinado pelo backend; o navegador não o vê.
    social_signup = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=4096)
    crp = serializers.CharField(required=False, allow_blank=True)
    crp_number = serializers.CharField(required=False, allow_blank=True)
    specialty = serializers.CharField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_blank=True)
    terms_accepted = serializers.BooleanField()
    privacy_accepted = serializers.BooleanField()
    # Cadastro de quem foi convidado para uma equipe: sem plano, entra direto
    # na organização usando a assinatura dela.
    invitation_token = serializers.CharField(
        write_only=True, required=False, allow_blank=True, max_length=256
    )

    def validate(self, attrs):
        social_token = attrs.pop("social_signup", "")
        if social_token:
            from apps.users.services.social_auth import SocialAuthError, read_pending

            try:
                identity = read_pending(social_token, kind="signup")
            except SocialAuthError as exc:
                raise serializers.ValidationError({"social_signup": exc.message}) from exc
            from apps.users.models import SocialAccount

            if SocialAccount.objects.filter(provider=identity["p"], subject=identity["sub"]).exists():
                raise serializers.ValidationError({"social_signup": "Esta conta já está cadastrada. Entre pelo login."})
            attrs["social_identity"] = identity
            # O e-mail é o confirmado pelo provedor, não o digitado.
            attrs["email"] = identity["email"]
        elif not attrs.get("password") or not attrs.get("password_confirm"):
            raise serializers.ValidationError({"password": "Informe e confirme a senha."})  # nosec B105

        if not attrs.get("terms_accepted"):
            raise serializers.ValidationError(
                {"terms_accepted": "É necessário aceitar os Termos de Uso."}
            )
        if not attrs.get("privacy_accepted"):
            raise serializers.ValidationError(
                {
                    "privacy_accepted": (
                        "É necessário aceitar a Política de Privacidade."
                    )
                }
            )

        invitation_token = attrs.pop("invitation_token", "")
        if invitation_token:
            attrs["invitation"] = _pending_invitation_for(invitation_token, attrs["email"])
            attrs["invitation_token"] = invitation_token
            attrs["plan_price"] = None
            return attrs

        plan_requested = bool(
            attrs.get("plan_price_id")
            or attrs.get("plan_price_slug")
            or attrs.get("plan_slug")
            or attrs.get("plan")
        )
        if not plan_requested:
            attrs["plan_price"] = None
            return attrs

        prices = PlanPrice.objects.select_related("plan").filter(
            is_active=True,
            plan__is_active=True,
        )
        price = None
        if attrs.get("plan_price_id"):
            price = prices.filter(pk=attrs["plan_price_id"]).first()
        elif attrs.get("plan_price_slug"):
            price = prices.filter(
                slug__iexact=attrs["plan_price_slug"]
            ).first()
        else:
            plan_slug = attrs.get("plan_slug") or attrs.get("plan")
            prices = prices.filter(plan__slug__iexact=plan_slug)
            if attrs.get("billing_cycle"):
                prices = prices.filter(
                    billing_interval=attrs["billing_cycle"]
                )
            if attrs.get("payment_mode"):
                prices = prices.filter(billing_model=attrs["payment_mode"])
            price = prices.order_by("total_amount", "billing_model").first()

        if not price or not price.is_available():
            raise serializers.ValidationError(
                {
                    "plan": (
                        "O plano ou a modalidade selecionada não está "
                        "disponível."
                    )
                }
            )
        attrs["plan_price"] = price
        return attrs


def _pending_invitation_for(raw_token: str, email: str):
    from django.utils import timezone

    from apps.organizations.models import OrganizationInvitation
    from apps.organizations.selectors import get_invitation_by_hash
    from apps.organizations.services.invitations import hash_invitation_token

    try:
        invitation = get_invitation_by_hash(token_hash=hash_invitation_token(raw_token))
    except OrganizationInvitation.DoesNotExist as exc:
        raise serializers.ValidationError(
            {"invitation_token": "Convite não encontrado. Peça um novo link a quem convidou."}  # nosec B105
        ) from exc
    if (
        invitation.status != OrganizationInvitation.Status.PENDING
        or invitation.expires_at <= timezone.now()
    ):
        raise serializers.ValidationError(
            {"invitation_token": "Este convite não está mais válido. Peça um novo link a quem convidou."}  # nosec B105
        )
    if invitation.email.casefold() != (email or "").strip().casefold():
        raise serializers.ValidationError(
            {"email": "Use o mesmo e-mail que recebeu o convite."}
        )
    return invitation
