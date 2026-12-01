"""
apps/users/models.py
Modelo de usuário customizado para terapeutas, secretárias e administradores.
"""

import uuid

from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone as django_timezone

from apps.core.fields.encrypted import EncryptedTextField
from apps.core.validators import validate_phone, validate_professional_registration

from .managers import UserManager


class User(AbstractBaseUser, PermissionsMixin):
    """
    Usuário do sistema. O identificador principal é o e-mail.
    Suporta três papéis: Terapeuta, Secretária e Administrador de Clínica.
    """

    class Role(models.TextChoices):
        THERAPIST = "therapist", "Terapeuta"
        SECRETARY = "secretary", "Secretária"
        ADMIN = "admin", "Administrador"

    # ── Identificação ───────────────────────────────────────────────────────
    email = models.EmailField(unique=True, verbose_name="E-mail")
    full_name = models.CharField(max_length=255, verbose_name="Nome completo")

    # ── Perfil profissional ─────────────────────────────────────────────────
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.THERAPIST,
        verbose_name="Papel no sistema",
    )
    display_name = models.CharField(
        max_length=120,
        blank=True,
        verbose_name="Nome de exibição",
    )
    profession = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="Profissão",
    )
    specialty = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="Especialidade",
        help_text="Ex: Psicologia Cognitivo-Comportamental, Fonoaudiologia...",
    )
    council_type = models.CharField(
        max_length=20,
        blank=True,
        verbose_name="Conselho profissional",
        help_text="Sigla do conselho (CRP, CRM, CREFITO, CRFa...).",
    )
    crp_number = models.CharField(
        max_length=24,
        blank=True,
        validators=[validate_professional_registration],
        verbose_name="Registro profissional",
        help_text="Número no conselho (ex.: 06/123456).",
    )
    therapeutic_approach = models.CharField(
        max_length=160,
        blank=True,
        verbose_name="Abordagem terapêutica",
    )
    bio = models.TextField(blank=True, verbose_name="Apresentação / Bio")
    phone = models.CharField(
        max_length=20,
        blank=True,
        validators=[validate_phone],
        verbose_name="Telefone",
    )
    avatar = models.ImageField(
        upload_to="avatars/",
        null=True,
        blank=True,
        verbose_name="Foto de perfil",
    )
    clinic_name = models.CharField(
        max_length=160,
        blank=True,
        verbose_name="Nome da clínica",
    )
    professional_address = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Endereço profissional",
    )

    # ── Configurações de agenda ─────────────────────────────────────────────
    default_session_duration = models.PositiveIntegerField(
        default=50,
        verbose_name="Duração padrão da sessão (min)",
    )
    default_session_value = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=0,
        verbose_name="Valor padrão da sessão (R$)",
    )
    default_modality = models.CharField(
        max_length=20,
        choices=[("in_person", "Presencial"), ("online", "Online"), ("hybrid", "Híbrido")],
        default="in_person",
        verbose_name="Modalidade padrão",
    )
    timezone = models.CharField(max_length=64, default="America/Sao_Paulo")
    language = models.CharField(max_length=10, default="pt-BR")
    date_format = models.CharField(max_length=20, default="DD/MM/YYYY")
    time_format = models.CharField(max_length=10, default="24h")

    # ── Ciclo de vida da conta ──────────────────────────────────────────────
    email_verified_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="E-mail confirmado em",
    )
    terms_accepted_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Termos aceitos em",
    )
    privacy_accepted_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Política de privacidade aceita em",
    )
    trial_used_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        verbose_name="Teste gratuito utilizado em",
    )
    onboarding_completed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Onboarding concluído em",
    )

    # ── Controle de conta ───────────────────────────────────────────────────
    is_active = models.BooleanField(default=True, verbose_name="Ativo")
    is_staff = models.BooleanField(default=False, verbose_name="Staff")
    date_joined = models.DateTimeField(default=django_timezone.now, verbose_name="Data de cadastro")
    last_login = models.DateTimeField(null=True, blank=True, verbose_name="Último login")

    # Contador de tentativas de login para bloqueio de conta
    failed_login_attempts = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        verbose_name = "Usuário"
        verbose_name_plural = "Usuários"
        ordering = ["full_name"]

    def __str__(self):
        return f"{self.full_name} ({self.email})"

    @property
    def is_therapist(self) -> bool:
        return self.role == self.Role.THERAPIST

    @property
    def is_secretary(self) -> bool:
        return self.role == self.Role.SECRETARY

    @property
    def is_admin_role(self) -> bool:
        return self.role == self.Role.ADMIN

    @property
    def onboarding_completed(self) -> bool:
        return self.onboarding_completed_at is not None

    @property
    def has_used_trial(self) -> bool:
        return self.trial_used_at is not None

    def lock_account(self, minutes: int = 30) -> None:
        """Bloqueia a conta por X minutos após tentativas falhas consecutivas."""
        from datetime import timedelta

        self.locked_until = django_timezone.now() + timedelta(minutes=minutes)
        self.save(update_fields=["locked_until"])

    def is_locked(self) -> bool:
        """Retorna True se a conta está bloqueada no momento."""
        if self.locked_until and django_timezone.now() < self.locked_until:
            return True
        return False

    def reset_login_attempts(self) -> None:
        """Reseta o contador de tentativas após login bem-sucedido."""
        self.failed_login_attempts = 0
        self.locked_until = None
        self.save(update_fields=["failed_login_attempts", "locked_until"])


class AuthSession(models.Model):
    """Sessão revogável associada a um refresh token rotativo."""

    public_id = models.UUIDField(
        default=uuid.uuid4,
        unique=True,
        editable=False,
        db_index=True,
        verbose_name="Identificador público",
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="auth_sessions",
        verbose_name="Usuário",
    )
    refresh_jti = models.CharField(
        max_length=255,
        unique=True,
        verbose_name="JTI do refresh token",
    )
    user_agent = models.CharField(
        max_length=255,
        blank=True,
        verbose_name="Agente do dispositivo",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criada em")
    last_seen_at = models.DateTimeField(default=django_timezone.now, verbose_name="Última atividade")
    expires_at = models.DateTimeField(db_index=True, verbose_name="Expira em")
    revoked_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        verbose_name="Revogada em",
    )
    revoked_reason = models.CharField(
        max_length=80,
        blank=True,
        verbose_name="Motivo da revogação",
    )

    class Meta:
        verbose_name = "Sessão autenticada"
        verbose_name_plural = "Sessões autenticadas"
        ordering = ["-last_seen_at"]
        indexes = [
            models.Index(
                fields=["user", "revoked_at", "expires_at"],
                name="users_auths_user_active_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"Sessão {self.public_id} do usuário {self.user_id}"

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None and self.expires_at > django_timezone.now()


class SocialAccount(models.Model):
    """Identidade de um provedor externo (Google, Microsoft) ligada a um usuário.

    Guarda só o identificador estável do provedor (``sub``) e o e-mail visto no
    último login. Nenhum token do provedor é persistido.
    """

    class Provider(models.TextChoices):
        GOOGLE = "google", "Google"
        MICROSOFT = "microsoft", "Microsoft"

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="social_accounts",
        verbose_name="Usuário",
    )
    provider = models.CharField(max_length=20, choices=Provider.choices, verbose_name="Provedor")
    subject = models.CharField(max_length=255, verbose_name="Identificador no provedor")
    email = models.EmailField(blank=True, verbose_name="E-mail no provedor")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Conectada em")
    last_login_at = models.DateTimeField(null=True, blank=True, verbose_name="Último acesso")

    class Meta:
        verbose_name = "Conta conectada"
        verbose_name_plural = "Contas conectadas"
        constraints = [
            models.UniqueConstraint(fields=["provider", "subject"], name="users_social_provider_subject_uniq"),
            models.UniqueConstraint(fields=["user", "provider"], name="users_social_user_provider_uniq"),
        ]

    def __str__(self) -> str:
        return f"{self.get_provider_display()} do usuário {self.user_id}"


class WorkingHours(models.Model):
    """Horários de atendimento configurados pelo terapeuta para cada dia da semana."""

    class Weekday(models.IntegerChoices):
        MONDAY = 0, "Segunda-feira"
        TUESDAY = 1, "Terça-feira"
        WEDNESDAY = 2, "Quarta-feira"
        THURSDAY = 3, "Quinta-feira"
        FRIDAY = 4, "Sexta-feira"
        SATURDAY = 5, "Sábado"
        SUNDAY = 6, "Domingo"

    therapist = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="working_hours",
        verbose_name="Terapeuta",
    )
    weekday = models.IntegerField(choices=Weekday.choices, verbose_name="Dia da semana")
    start_time = models.TimeField(verbose_name="Início do atendimento")
    end_time = models.TimeField(verbose_name="Fim do atendimento")
    is_active = models.BooleanField(default=True, verbose_name="Ativo")

    class Meta:
        verbose_name = "Horário de Atendimento"
        verbose_name_plural = "Horários de Atendimento"
        unique_together = ("therapist", "weekday")
        ordering = ["weekday", "start_time"]

    def __str__(self):
        return f"{self.therapist.full_name} – {self.get_weekday_display()} {self.start_time}–{self.end_time}"


class PracticeSettings(models.Model):
    """Preferências institucionais, de agenda e comunicação da conta proprietária."""

    class PixKeyType(models.TextChoices):
        CPF = "cpf", "CPF"
        CNPJ = "cnpj", "CNPJ"
        EMAIL = "email", "E-mail"
        PHONE = "phone", "Telefone"
        RANDOM = "random", "Chave aleatória"

    class BankAccountType(models.TextChoices):
        CHECKING = "checking", "Corrente"
        SAVINGS = "savings", "Poupança"
        PAYMENT = "payment", "Pagamento"

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="practice_settings",
    )
    trade_name = models.CharField(max_length=160, blank=True, verbose_name="Razão social")
    document = models.CharField(max_length=32, blank=True, verbose_name="CPF ou CNPJ")
    phone = models.CharField(max_length=20, blank=True, validators=[validate_phone])
    email = models.EmailField(blank=True)
    address = models.JSONField(default=dict, blank=True)
    timezone = models.CharField(max_length=64, default="America/Sao_Paulo")
    currency = models.CharField(max_length=3, default="BRL")

    appointment_interval_minutes = models.PositiveSmallIntegerField(default=0)
    minimum_booking_notice_hours = models.PositiveSmallIntegerField(default=0)
    cancellation_notice_hours = models.PositiveSmallIntegerField(default=24)
    allow_overbooking = models.BooleanField(default=False)
    consider_holidays = models.BooleanField(default=False)
    reminders_enabled = models.BooleanField(default=True)
    reminder_minutes = models.PositiveIntegerField(default=1440)

    internal_communications_enabled = models.BooleanField(default=True)
    message_preview_enabled = models.BooleanField(default=True)
    auto_mark_read = models.BooleanField(default=False)
    mentions_enabled = models.BooleanField(default=True)
    notify_mentions = models.BooleanField(default=True)
    quiet_hours_enabled = models.BooleanField(default=False)
    quiet_hours_start = models.TimeField(null=True, blank=True)
    quiet_hours_end = models.TimeField(null=True, blank=True)
    communication_policy = models.TextField(blank=True)

    # Identidade visual usada no cabeçalho de documentos e PDFs.
    logo = models.ImageField(upload_to="practice-logos/", null=True, blank=True, verbose_name="Logo")

    # Políticas de falta e cancelamento comunicadas ao paciente.
    cancellation_policy = models.TextField(blank=True, verbose_name="Política de cancelamento")
    no_show_policy = models.TextField(blank=True, verbose_name="Política de faltas")
    charge_late_cancellation = models.BooleanField(default=False, verbose_name="Cobrar cancelamento tardio")
    late_cancellation_fee_percent = models.PositiveSmallIntegerField(
        default=100, verbose_name="Percentual cobrado no cancelamento tardio"
    )
    charge_no_show = models.BooleanField(default=True, verbose_name="Cobrar falta sem aviso")
    no_show_fee_percent = models.PositiveSmallIntegerField(default=100, verbose_name="Percentual cobrado na falta")

    # Dados para recebimento usados em cobranças. Sensíveis: criptografados em
    # repouso e nunca registrados em logs ou auditoria.
    pix_key_type = models.CharField(max_length=10, choices=PixKeyType.choices, blank=True, verbose_name="Tipo da chave PIX")
    pix_key = EncryptedTextField(blank=True, verbose_name="Chave PIX")
    bank_code = models.CharField(max_length=3, blank=True, verbose_name="Código do banco")
    bank_name = models.CharField(max_length=80, blank=True, verbose_name="Banco")
    bank_agency = EncryptedTextField(blank=True, verbose_name="Agência")
    bank_account = EncryptedTextField(blank=True, verbose_name="Conta")
    bank_account_type = models.CharField(
        max_length=10, choices=BankAccountType.choices, blank=True, verbose_name="Tipo de conta"
    )
    account_holder_name = models.CharField(max_length=160, blank=True, verbose_name="Titular da conta")
    account_holder_document = EncryptedTextField(blank=True, verbose_name="CPF ou CNPJ do titular")
    payment_instructions = models.TextField(blank=True, verbose_name="Instruções de pagamento")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Configurações da prática"
        verbose_name_plural = "Configurações das práticas"

    def __str__(self) -> str:
        return f"Configurações de {self.user.email}"


class MFADevice(models.Model):
    """App autenticador (TOTP) da verificação em duas etapas.

    O segredo fica criptografado em repouso. ``last_used_step`` impede reutilizar
    o mesmo código dentro da janela de 30 segundos.
    """

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="mfa_device",
        verbose_name="Usuário",
    )
    secret = EncryptedTextField(verbose_name="Segredo TOTP")
    confirmed_at = models.DateTimeField(null=True, blank=True, verbose_name="Ativado em")
    last_used_step = models.BigIntegerField(default=0, verbose_name="Último passo usado")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criado em")

    class Meta:
        verbose_name = "Verificação em duas etapas"
        verbose_name_plural = "Verificações em duas etapas"

    def __str__(self) -> str:
        return f"Verificação em duas etapas do usuário {self.user_id}"

    @property
    def is_confirmed(self) -> bool:
        return self.confirmed_at is not None


class MFARecoveryCode(models.Model):
    """Código de uso único para entrar sem o app autenticador. Só o hash é guardado."""

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="mfa_recovery_codes",
        verbose_name="Usuário",
    )
    code_hash = models.CharField(max_length=64, verbose_name="Hash do código")
    used_at = models.DateTimeField(null=True, blank=True, verbose_name="Usado em")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Criado em")

    class Meta:
        verbose_name = "Código de recuperação"
        verbose_name_plural = "Códigos de recuperação"
        indexes = [models.Index(fields=["user", "used_at"], name="users_mfarc_user_used_idx")]

    def __str__(self) -> str:
        return f"Código de recuperação do usuário {self.user_id}"


class AccountDeletionRequest(models.Model):
    """Pedido do titular para excluir a conta (LGPD, art. 18).

    Não apaga nada sozinho: prontuários têm prazo legal de guarda e pacientes
    podem precisar ser transferidos. O encarregado analisa e conclui.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pendente"
        CANCELED = "canceled", "Cancelado pelo titular"
        COMPLETED = "completed", "Concluído"
        REJECTED = "rejected", "Recusado"

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="deletion_requests",
        verbose_name="Usuário",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    reason = models.TextField(blank=True, max_length=1000, verbose_name="Motivo informado")
    requested_at = models.DateTimeField(auto_now_add=True, verbose_name="Pedido em")
    resolved_at = models.DateTimeField(null=True, blank=True, verbose_name="Resolvido em")
    resolution_note = models.TextField(blank=True, verbose_name="Observação da resolução")

    class Meta:
        verbose_name = "Pedido de exclusão de conta"
        verbose_name_plural = "Pedidos de exclusão de conta"
        ordering = ["-requested_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user"],
                condition=models.Q(status="pending"),
                name="users_one_pending_deletion_request",
            ),
        ]

    def __str__(self) -> str:
        return f"Pedido de exclusão do usuário {self.user_id} ({self.status})"
