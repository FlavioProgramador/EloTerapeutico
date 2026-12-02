"""Agendamento online: configuração do terapeuta, pedidos da equipe e página pública."""

from __future__ import annotations

from datetime import timedelta

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.communications.services.whatsapp import api_channel, otp_ready
from apps.core.ratelimit import client_ip_key
from apps.core.validators import validate_cpf
from apps.organizations.models import Organization, ProfessionalProfile
from apps.scheduling.api.v1.permissions import SchedulingAccessPermission
from apps.scheduling.models import Appointment, OnlineBookingInterest, OnlineBookingProfile, OnlineBookingRequest
from apps.scheduling.services.booking_page import (
    check_code,
    organization_by_slug,
    page_for,
    public_image,
    public_path,
    record_visit,
)
from apps.scheduling.services.booking_public import (
    add_interest,
    interests_visible_to,
    next_slot,
    public_contact,
    public_photo,
    public_therapist,
)
from apps.scheduling.services.online_booking import (
    available_slots,
    can_offer_booking,
    confirm_request,
    confirms_alone,
    create_request,
    decline_request,
    profile_timezone,
    public_profiles,
    requests_visible_to,
    save_profile,
)


def _django_errors(exc: DjangoValidationError) -> ValidationError:
    if hasattr(exc, "message_dict"):
        return ValidationError(exc.message_dict)
    return ValidationError({"detail": " ".join(exc.messages)})


# --- Configuração (terapeuta) ----------------------------------------------------


class WindowSerializer(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    start_time = serializers.TimeField()
    end_time = serializers.TimeField()

    def validate(self, attrs):
        if attrs["end_time"] <= attrs["start_time"]:
            raise ValidationError({"end_time": "O fim da faixa deve ser depois do início."})
        return attrs


class OnlineBookingProfileSerializer(serializers.ModelSerializer):
    windows = WindowSerializer(many=True, required=False)

    class Meta:
        model = OnlineBookingProfile
        fields = [
            "public_id",
            "is_enabled",
            "confirmation_mode",
            "session_minutes",
            "buffer_minutes",
            "min_notice_hours",
            "max_days_ahead",
            "offer_in_person",
            "offer_online",
            "intro",
            "windows",
        ]
        read_only_fields = ["public_id"]

    def validate_windows(self, windows):
        by_day: dict[int, list] = {}
        for window in sorted(windows, key=lambda item: (item["weekday"], item["start_time"])):
            previous = by_day.setdefault(window["weekday"], [])
            if previous and window["start_time"] < previous[-1]["end_time"]:
                raise ValidationError("Há faixas sobrepostas no mesmo dia.")
            previous.append(window)
        return windows


class PublicProfileSerializer(serializers.ModelSerializer):
    """O que o profissional mostra na página. Só aparece com ``is_public`` ligado."""

    specialties = serializers.ListField(
        child=serializers.CharField(max_length=60, allow_blank=True), max_length=6, required=False
    )

    class Meta:
        model = ProfessionalProfile
        fields = ["is_public", "professional_title", "council_type", "council_region", "council_number", "specialties", "bio"]
        extra_kwargs = {"bio": {"max_length": 800, "required": False, "allow_blank": True}}

    def validate_specialties(self, value):
        return [item.strip() for item in value if item.strip()]


def _professional_for(request) -> ProfessionalProfile | None:
    membership = request.organization_membership
    if membership is None:
        return None
    return ProfessionalProfile.objects.filter(membership=membership).first()


class OnlineBookingProfileView(APIView):
    """GET/PUT da configuração do próprio usuário na organização ativa."""

    permission_classes = [SchedulingAccessPermission]

    def _payload(self, request, profile):
        organization = request.organization
        if profile:
            data = dict(OnlineBookingProfileSerializer(profile).data)
        else:
            # Perfil ainda não salvo não tem relação: ler as faixas daria erro.
            empty = OnlineBookingProfileSerializer(OnlineBookingProfile())
            empty.fields.pop("windows")
            data = {**empty.data, "public_id": None, "windows": []}
        data["can_offer"] = can_offer_booking(organization=organization, user=request.user)
        data["public_path"] = public_path(organization)
        professional = _professional_for(request)
        data["public_profile"] = PublicProfileSerializer(professional or ProfessionalProfile()).data
        data["has_photo"] = bool(request.user.avatar)
        return data

    def get(self, request):
        profile = (
            OnlineBookingProfile.objects.filter(organization=request.organization, therapist=request.user)
            .prefetch_related("windows")
            .first()
        )
        return Response(self._payload(request, profile))

    def put(self, request):
        serializer = OnlineBookingProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        windows = data.pop("windows", [])
        public = None
        if "public_profile" in request.data:
            public = PublicProfileSerializer(data=request.data.get("public_profile") or {}, partial=True)
            public.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                profile = save_profile(
                    organization=request.organization, therapist=request.user, data=data, windows=windows
                )
                if public is not None and request.organization_membership is not None:
                    professional, _ = ProfessionalProfile.objects.select_for_update().get_or_create(
                        membership=request.organization_membership
                    )
                    for field, value in public.validated_data.items():
                        setattr(professional, field, value)
                    professional.save()
        except DjangoValidationError as exc:
            raise _django_errors(exc) from exc
        return Response(self._payload(request, profile))


# --- Pedidos (equipe) -------------------------------------------------------------


class OnlineBookingRequestSerializer(serializers.ModelSerializer):
    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True)
    modality_display = serializers.CharField(source="get_modality_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    is_known_patient = serializers.SerializerMethodField()

    class Meta:
        model = OnlineBookingRequest
        fields = [
            "id",
            "therapist",
            "therapist_name",
            "start_time",
            "end_time",
            "modality",
            "modality_display",
            "full_name",
            "email",
            "phone",
            "message",
            "phone_verified",
            "patient",
            "is_known_patient",
            "status",
            "status_display",
            "appointment",
            "decline_reason",
            "decided_at",
            "created_at",
        ]
        read_only_fields = fields

    def get_is_known_patient(self, booking) -> bool:
        """Já era paciente? Antes da decisão, pelo cadastro encontrado; depois, pelo tipo da sessão criada."""

        if booking.appointment_id is not None:
            return booking.appointment.appointment_type != Appointment.AppointmentType.ASSESSMENT
        return booking.patient_id is not None


class DeclineSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True)


class OnlineBookingRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [SchedulingAccessPermission]
    serializer_class = OnlineBookingRequestSerializer
    pagination_class = None

    def get_queryset(self):
        queryset = requests_visible_to(
            organization=self.request.organization,
            membership=self.request.organization_membership,
            user=self.request.user,
        )
        wanted = self.request.query_params.get("status")
        if wanted in OnlineBookingRequest.Status.values:
            queryset = queryset.filter(status=wanted)
        return queryset[:200]

    def get_object(self):
        booking = get_object_or_404(
            requests_visible_to(
                organization=self.request.organization,
                membership=self.request.organization_membership,
                user=self.request.user,
            ),
            pk=self.kwargs["pk"],
        )
        self.check_object_permissions(self.request, booking)
        return booking

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        try:
            booking = confirm_request(booking=self.get_object(), actor=request.user)
        except DjangoValidationError as exc:
            raise _django_errors(exc) from exc
        return Response(self.get_serializer(booking).data)

    @action(detail=True, methods=["post"])
    def decline(self, request, pk=None):
        serializer = DeclineSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            booking = decline_request(
                booking=self.get_object(), actor=request.user, reason=serializer.validated_data.get("reason", "")
            )
        except DjangoValidationError as exc:
            raise _django_errors(exc) from exc
        return Response(self.get_serializer(booking).data)


# --- Página pública ---------------------------------------------------------------


def _no_store(response: Response) -> Response:
    response["Cache-Control"] = "no-store, private, max-age=0"
    response["Referrer-Policy"] = "no-referrer"
    return response


def _organization(slug: str) -> Organization:
    organization = organization_by_slug(slug)
    if organization is None:
        raise NotFound()
    return organization


def _profile(organization: Organization, public_id) -> OnlineBookingProfile:
    profile = public_profiles(organization).filter(public_id=public_id).first()
    if profile is None:
        raise ValidationError({"detail": "Este profissional não está com agenda aberta."})
    return profile


@method_decorator(ratelimit(key=client_ip_key, rate="60/m", block=True, method="GET"), name="get")
class PublicBookingContextView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, slug):
        organization = _organization(slug)
        page = page_for(organization)
        if page.is_enabled:
            record_visit(
                organization,
                ip=client_ip_key("booking-visit", request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
            )
        therapists = [
            {
                "id": str(profile.public_id),
                "name": profile.therapist.full_name,
                "session_minutes": profile.session_minutes,
                "modalities": profile.modalities,
                "intro": profile.intro,
                "requires_approval": not confirms_alone(profile),
                **public_therapist(profile, page),
            }
            for profile in public_profiles(organization)
        ]
        return _no_store(
            Response(
                {
                    "clinic_name": organization.name,
                    "therapists": therapists,
                    "primary_color": page.primary_color,
                    "secondary_color": page.secondary_color,
                    "welcome": page.welcome,
                    "description": page.description,
                    "policy": page.policy,
                    "has_logo": bool(public_image(organization, "logo")),
                    "has_banner": bool(page.banner),
                    "require_cpf": page.require_cpf,
                    "require_verification": page.require_verification,
                    # Exigida e sem canal: a página avisa em vez de aceitar pedido sem verificação.
                    "verification_available": not page.require_verification or otp_ready(organization),
                    "contact": public_contact(organization, page),
                    "faq": page.faq,
                    # Lembrete por WhatsApp só faz sentido com o número da clínica conectado.
                    "whatsapp_reminders": api_channel(organization) is not None,
                }
            )
        )


@method_decorator(ratelimit(key=client_ip_key, rate="60/m", block=True, method="GET"), name="get")
class PublicBookingSlotsView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, slug, public_id):
        profile = _profile(_organization(slug), public_id)
        start = parse_date(request.query_params.get("start", "") or "") or timezone.localdate()
        tz = profile_timezone(profile)
        days: dict[str, list[str]] = {}
        for slot in available_slots(profile, start_date=start, days=7):
            local = slot.start.astimezone(tz)
            days.setdefault(local.date().isoformat(), []).append(local.isoformat())
        upcoming = None
        if not days:
            found = next_slot(profile, after=start + timedelta(days=7))
            upcoming = found.start.astimezone(tz).isoformat() if found else None
        return _no_store(Response({"start": start.isoformat(), "days": days, "next": upcoming}))


class PublicBookingRequestSerializer(serializers.Serializer):
    start = serializers.CharField()
    modality = serializers.ChoiceField(choices=Appointment.Modality.choices)
    full_name = serializers.CharField(min_length=3, max_length=160)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(min_length=10, max_length=20)
    message = serializers.CharField(max_length=300, required=False, allow_blank=True)
    consent = serializers.BooleanField()
    cpf = serializers.CharField(max_length=14, required=False, allow_blank=True)
    code = serializers.CharField(max_length=6, required=False, allow_blank=True)
    policy_accepted = serializers.BooleanField(required=False, default=False)
    whatsapp_reminders = serializers.BooleanField(required=False, default=False)
    # Armadilha para robôs: pessoas não veem este campo.
    website = serializers.CharField(required=False, allow_blank=True)

    def validate_start(self, value):
        parsed = parse_datetime(value)
        if parsed is None or parsed.tzinfo is None:
            raise ValidationError("Horário inválido.")
        return parsed

    def validate_phone(self, value):
        digits = "".join(ch for ch in value if ch.isdigit())
        if not 10 <= len(digits) <= 13:
            raise ValidationError("Informe um telefone com DDD.")
        return value

    def validate_cpf(self, value):
        digits = "".join(ch for ch in value if ch.isdigit())
        if digits:
            try:
                validate_cpf(digits)
            except DjangoValidationError as exc:
                raise ValidationError("CPF inválido.") from exc
        elif value.strip():
            raise ValidationError("CPF inválido.")
        return digits

    def validate_consent(self, value):
        if not value:
            raise ValidationError("É preciso concordar com o uso dos dados para o agendamento.")
        return value


@method_decorator(ratelimit(key=client_ip_key, rate="5/m", block=True, method="POST"), name="post")
@method_decorator(ratelimit(key=client_ip_key, rate="20/h", block=True, method="POST"), name="post")
class PublicBookingRequestView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def post(self, request, slug, public_id):
        organization = _organization(slug)
        profile = _profile(organization, public_id)
        page = page_for(organization)
        serializer = PublicBookingRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data.get("website"):
            # Robô: responde como se tivesse dado certo, sem criar nada.
            return _no_store(Response({"status": "pending"}, status=status.HTTP_201_CREATED))
        if page.require_cpf and not data.get("cpf"):
            raise ValidationError({"cpf": "Informe o CPF."})
        if page.policy and not data["policy_accepted"]:
            raise ValidationError({"policy_accepted": "É preciso aceitar a política de cancelamento."})
        try:
            verification = (
                check_code(organization, data["phone"], data.get("code", "")) if page.require_verification else None
            )
            booking = create_request(
                profile=profile,
                start=data["start"],
                modality=data["modality"],
                full_name=data["full_name"],
                email=data["email"],
                phone=data["phone"],
                message=data.get("message", ""),
                # Só guarda o CPF quando a clínica pede.
                cpf=data.get("cpf", "") if page.require_cpf else "",
                verification=verification,
                policy_accepted=bool(page.policy),
                whatsapp_reminders=data["whatsapp_reminders"] and api_channel(organization) is not None,
            )
        except DjangoValidationError as exc:
            raise _django_errors(exc) from exc
        tz = profile_timezone(profile)
        return _no_store(
            Response(
                {
                    "status": booking.status,
                    "start": booking.start_time.astimezone(tz).isoformat(),
                    "therapist": profile.therapist.full_name,
                },
                status=status.HTTP_201_CREATED,
            )
        )


# --- Aviso de vaga e foto ------------------------------------------------------------------


class PublicInterestSerializer(serializers.Serializer):
    full_name = serializers.CharField(min_length=3, max_length=160)
    email = serializers.EmailField(max_length=254)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    period = serializers.ChoiceField(choices=OnlineBookingInterest.Period.choices, default=OnlineBookingInterest.Period.ANY)
    modality = serializers.ChoiceField(choices=Appointment.Modality.choices, required=False, allow_blank=True, default="")
    consent = serializers.BooleanField()
    website = serializers.CharField(required=False, allow_blank=True)

    def validate_consent(self, value):
        if not value:
            raise ValidationError("É preciso concordar com o uso dos dados para receber o aviso.")
        return value


@method_decorator(ratelimit(key=client_ip_key, rate="5/m", block=True, method="POST"), name="post")
@method_decorator(ratelimit(key=client_ip_key, rate="20/h", block=True, method="POST"), name="post")
class PublicBookingInterestView(APIView):
    """Pedido de aviso de vaga. A resposta é sempre a mesma, para não revelar quem já pediu."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    def post(self, request, slug, public_id):
        profile = _profile(_organization(slug), public_id)
        serializer = PublicInterestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if not data.get("website"):
            try:
                add_interest(
                    profile=profile,
                    full_name=data["full_name"],
                    email=data["email"],
                    phone=data.get("phone", ""),
                    period=data["period"],
                    modality=data.get("modality", ""),
                )
            except DjangoValidationError as exc:
                raise _django_errors(exc) from exc
        return _no_store(Response({"status": "waiting"}, status=status.HTTP_201_CREATED))


@method_decorator(ratelimit(key=client_ip_key, rate="120/m", block=True, method="GET"), name="get")
class PublicBookingPhotoView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, slug, public_id):
        from apps.users.api.settings_views import _image_response

        organization = organization_by_slug(slug)
        profile = public_profiles(organization).filter(public_id=public_id).first() if organization else None
        if profile is None:
            raise NotFound()
        return _image_response(public_photo(profile))


class OnlineBookingInterestSerializer(serializers.ModelSerializer):
    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True)
    period_display = serializers.CharField(source="get_period_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = OnlineBookingInterest
        fields = [
            "id",
            "therapist",
            "therapist_name",
            "full_name",
            "email",
            "phone",
            "period",
            "period_display",
            "modality",
            "status",
            "status_display",
            "notified_at",
            "created_at",
        ]
        read_only_fields = fields


class OnlineBookingInterestViewSet(mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Pedidos de aviso de vaga feitos pela página. Remover não apaga: só tira da lista."""

    permission_classes = [SchedulingAccessPermission]
    serializer_class = OnlineBookingInterestSerializer
    pagination_class = None

    def _base(self):
        return interests_visible_to(
            organization=self.request.organization,
            membership=self.request.organization_membership,
            user=self.request.user,
        )

    def get_queryset(self):
        queryset = self._base()
        wanted = self.request.query_params.get("status")
        if wanted in OnlineBookingInterest.Status.values:
            queryset = queryset.filter(status=wanted)
        return queryset.order_by("-created_at")[:200]

    def get_object(self):
        interest = get_object_or_404(self._base(), pk=self.kwargs["pk"])
        self.check_object_permissions(self.request, interest)
        return interest

    def perform_destroy(self, instance):
        instance.status = OnlineBookingInterest.Status.REMOVED
        instance.save(update_fields=["status", "updated_at"])
