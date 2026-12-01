"""Sincronização com Google Agenda, Outlook e iCloud por links iCal.

Ida (feed): as sessões do terapeuta num .ics assinado pelo calendário externo.
O título leva só as iniciais do paciente; nada clínico vai junto.

Volta (importação): o endereço secreto iCal da agenda pessoal. O servidor só
busca HTTPS em domínios de calendário conhecidos (sem seguir redirecionamento
para fora deles), com teto de tamanho e de tempo, e guarda apenas os horários
ocupados como bloqueios de agenda, sem títulos nem descrições.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx
from dateutil.rrule import rrulestr
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.scheduling.models import Appointment, CalendarSync, ScheduleBlock
from apps.scheduling.models.calendar_sync import hash_feed_token

logger = logging.getLogger(__name__)

FEED_PAST_DAYS = 30
FEED_FUTURE_DAYS = 180
IMPORT_DAYS_AHEAD = 120
MAX_IMPORT_BYTES = 3 * 1024 * 1024
MAX_BUSY_BLOCKS = 2000
ALLOWED_HOSTS = ("calendar.google.com", "outlook.office365.com", "outlook.live.com", "outlook.office.com")
ALLOWED_SUFFIXES = (".icloud.com",)


# --- Feed (ida) ----------------------------------------------------------------------


def sync_for(*, organization, therapist) -> CalendarSync:
    sync, _ = CalendarSync.objects.get_or_create(organization=organization, therapist=therapist)
    return sync


def enable_feed(sync: CalendarSync, *, rotate: bool = False) -> CalendarSync:
    if rotate or not sync.feed_token:
        sync.rotate_feed_token()
    sync.feed_enabled = True
    sync.save(update_fields=["feed_enabled", "feed_token", "feed_token_hash", "updated_at"])
    return sync


def disable_feed(sync: CalendarSync) -> CalendarSync:
    sync.feed_enabled = False
    sync.save(update_fields=["feed_enabled", "updated_at"])
    return sync


def sync_by_feed_token(raw: str) -> CalendarSync | None:
    if not raw or len(raw) > 128:
        return None
    return (
        CalendarSync.objects.select_related("therapist", "organization")
        .filter(feed_enabled=True, feed_token_hash=hash_feed_token(raw))
        .first()
    )


def _initials(name: str) -> str:
    parts = [part for part in re.split(r"\s+", (name or "").strip()) if part and part.lower() not in {"da", "de", "do", "das", "dos", "e"}]
    return ".".join(part[0].upper() for part in parts[:3]) + "." if parts else ""


def _ics_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _ics_time(value: datetime) -> str:
    return value.astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")


def _fold(line: str) -> str:
    """Linhas de no máximo 75 octetos, como pede o RFC 5545."""

    out, current = [], ""
    for char in line:
        if len((current + char).encode()) > 74:
            out.append(current)
            current = " " + char
        else:
            current += char
    out.append(current)
    return "\r\n".join(out)


def render_feed(sync: CalendarSync, *, now: datetime | None = None) -> str:
    now = now or timezone.now()
    appointments = (
        Appointment.objects.filter(
            organization=sync.organization,
            therapist=sync.therapist,
            status__in=(Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED),
            start_time__gte=now - timedelta(days=FEED_PAST_DAYS),
            start_time__lte=now + timedelta(days=FEED_FUTURE_DAYS),
        )
        .select_related("patient")
        .order_by("start_time")
    )
    agenda_url = f"{settings.FRONTEND_URL.rstrip('/')}/dashboard/agenda"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Elo Terapeutico//Agenda//PT-BR",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_ics_escape(f'Elo · {sync.therapist.full_name}')}",
        "X-PUBLISHED-TTL:PT1H",
    ]
    stamp = _ics_time(now)
    for item in appointments:
        initials = _initials(item.patient.full_name)
        title = f"Sessão · {initials}" if initials else "Sessão"
        if item.modality == Appointment.Modality.ONLINE:
            title += " (online)"
        lines += [
            "BEGIN:VEVENT",
            f"UID:appointment-{item.pk}@elo-terapeutico",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{_ics_time(item.start_time)}",
            f"DTEND:{_ics_time(item.end_time)}",
            f"SUMMARY:{_ics_escape(title)}",
            f"DESCRIPTION:{_ics_escape('Detalhes no Elo.')}",
            f"URL:{agenda_url}",
            "STATUS:CONFIRMED" if item.status == Appointment.Status.CONFIRMED else "STATUS:TENTATIVE",
            "TRANSP:OPAQUE",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(_fold(line) for line in lines) + "\r\n"


# --- Importação (volta) --------------------------------------------------------------


def normalize_import_url(raw: str) -> str:
    url = (raw or "").strip()
    if url.lower().startswith("webcal://"):
        url = "https://" + url[len("webcal://") :]
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    allowed = host in ALLOWED_HOSTS or any(host.endswith(suffix) for suffix in ALLOWED_SUFFIXES)
    if parsed.scheme != "https" or not allowed or parsed.username or parsed.password or parsed.port not in (None, 443):
        raise ValidationError(
            {"url": "Use o endereço secreto em formato iCal do Google Agenda, Outlook ou iCloud (https)."}
        )
    if len(url) > 1000:
        raise ValidationError({"url": "Endereço longo demais."})
    return url


def set_import_url(sync: CalendarSync, raw_url: str) -> CalendarSync:
    url = normalize_import_url(raw_url)
    sync.import_url = url
    sync.import_host = urlparse(url).hostname or ""
    sync.import_enabled = True
    sync.save(update_fields=["import_url", "import_host", "import_enabled", "updated_at"])
    return sync


@transaction.atomic
def disable_import(sync: CalendarSync) -> CalendarSync:
    sync.import_enabled = False
    sync.import_url = ""
    sync.import_host = ""
    sync.save(update_fields=["import_enabled", "import_url", "import_host", "updated_at"])
    ScheduleBlock.objects.filter(calendar_sync=sync).delete()
    return sync


def fetch_calendar(url: str) -> str:
    """Baixa o .ics só de domínios permitidos, sem sair deles em redirecionamentos."""

    current = normalize_import_url(url)
    with httpx.Client(timeout=10.0, follow_redirects=False, headers={"User-Agent": "Elo-Calendario/1.0"}) as client:
        for _ in range(3):
            with client.stream("GET", current) as response:
                if response.status_code in (301, 302, 303, 307, 308):
                    current = normalize_import_url(response.headers.get("location", ""))
                    continue
                if response.status_code != 200:
                    raise ValidationError(f"O calendário respondeu {response.status_code}.")
                chunks, size = [], 0
                for chunk in response.iter_bytes():
                    size += len(chunk)
                    if size > MAX_IMPORT_BYTES:
                        raise ValidationError("Calendário grande demais para importar.")
                    chunks.append(chunk)
                return b"".join(chunks).decode("utf-8", errors="replace")
    raise ValidationError("Redirecionamentos demais.")


@dataclass
class _Event:
    props: dict[str, tuple[dict[str, str], str]]
    multi: dict[str, list[tuple[dict[str, str], str]]]


def _unfold(text: str) -> list[str]:
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    return lines


def _split(line: str) -> tuple[str, dict[str, str], str]:
    head, _, value = line.partition(":")
    name, *params = head.split(";")
    parsed = {}
    for param in params:
        key, _, val = param.partition("=")
        parsed[key.upper()] = val.strip('"')
    return name.upper(), parsed, value


def _events(text: str) -> list[_Event]:
    events, current = [], None
    for line in _unfold(text):
        if line == "BEGIN:VEVENT":
            current = _Event({}, {})
        elif line == "END:VEVENT":
            if current is not None:
                events.append(current)
            current = None
        elif current is not None and ":" in line:
            name, params, value = _split(line)
            current.props.setdefault(name, (params, value))
            current.multi.setdefault(name, []).append((params, value))
    return events


def _zone(name: str | None, default: ZoneInfo) -> ZoneInfo:
    if not name:
        return default
    try:
        return ZoneInfo(name)
    except Exception:  # Outlook usa nomes do Windows: cai no fuso do terapeuta
        return default


def _parse_dt(params: dict[str, str], value: str, default: ZoneInfo) -> tuple[datetime, bool]:
    value = value.strip()
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", value):
        day = datetime.strptime(value[:8], "%Y%m%d")
        return day.replace(tzinfo=default), True
    if value.endswith("Z"):
        return datetime.strptime(value, "%Y%m%dT%H%M%SZ").replace(tzinfo=ZoneInfo("UTC")), False
    return datetime.strptime(value[:15], "%Y%m%dT%H%M%S").replace(tzinfo=_zone(params.get("TZID"), default)), False


def _duration(value: str) -> timedelta:
    match = re.fullmatch(r"([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", value.strip())
    if not match:
        return timedelta(0)
    sign, weeks, days, hours, minutes, seconds = match.groups()
    delta = timedelta(
        weeks=int(weeks or 0), days=int(days or 0), hours=int(hours or 0), minutes=int(minutes or 0), seconds=int(seconds or 0)
    )
    return -delta if sign == "-" else delta


def parse_busy(text: str, *, window_start: datetime, window_end: datetime, default_tz: ZoneInfo) -> list[tuple[datetime, datetime]]:
    """Intervalos ocupados dentro da janela (eventos com horário e não marcados como livres)."""

    busy: list[tuple[datetime, datetime]] = []
    overrides: dict[str, set[datetime]] = {}
    events = _events(text)
    for event in events:
        if "RECURRENCE-ID" in event.props and "UID" in event.props:
            params, value = event.props["RECURRENCE-ID"]
            moved, _ = _parse_dt(params, value, default_tz)
            overrides.setdefault(event.props["UID"][1], set()).add(moved)

    for event in events:
        if "DTSTART" not in event.props:
            continue
        status = event.props.get("STATUS", ({}, ""))[1].upper()
        transp = event.props.get("TRANSP", ({}, "OPAQUE"))[1].upper()
        if status == "CANCELLED" or transp == "TRANSPARENT":
            continue
        start, all_day = _parse_dt(*event.props["DTSTART"], default_tz)
        # Dia inteiro (feriado, aniversário) só bloqueia se vier marcado como ocupado.
        if all_day and "TRANSP" not in event.props:
            continue
        if "DTEND" in event.props:
            end, _ = _parse_dt(*event.props["DTEND"], default_tz)
        elif "DURATION" in event.props:
            end = start + _duration(event.props["DURATION"][1])
        else:
            end = start + (timedelta(days=1) if all_day else timedelta(0))
        length = end - start
        if length <= timedelta(0) or length > timedelta(days=14):
            continue

        if "RRULE" in event.props and "RECURRENCE-ID" not in event.props:
            try:
                rule = rrulestr(event.props["RRULE"][1], dtstart=start)
            except (ValueError, TypeError):
                continue
            excluded = set(overrides.get(event.props.get("UID", ({}, ""))[1], set()))
            for params, value in event.multi.get("EXDATE", []):
                for item in value.split(","):
                    if item.strip():
                        excluded.add(_parse_dt(params, item, default_tz)[0])
            for occurrence in rule.between(window_start - length, window_end, inc=True):
                if occurrence not in excluded:
                    busy.append((occurrence, occurrence + length))
                if len(busy) >= MAX_BUSY_BLOCKS:
                    break
        elif end > window_start and start < window_end:
            busy.append((start, end))
        if len(busy) >= MAX_BUSY_BLOCKS:
            break
    return sorted(busy)


def import_busy(sync: CalendarSync, *, now: datetime | None = None, text: str | None = None) -> int:
    """Lê a agenda pessoal e troca os bloqueios importados. Devolve quantos ficaram."""

    from apps.scheduling.services.online_booking import profile_timezone_for

    now = now or timezone.now()
    tz = profile_timezone_for(sync.therapist)
    try:
        content = text if text is not None else fetch_calendar(sync.import_url)
        busy = parse_busy(content, window_start=now, window_end=now + timedelta(days=IMPORT_DAYS_AHEAD), default_tz=tz)
    except (ValidationError, httpx.HTTPError) as exc:
        message = " ".join(exc.messages) if isinstance(exc, ValidationError) else "Não foi possível acessar o calendário."
        CalendarSync.objects.filter(pk=sync.pk).update(
            last_import_at=now, last_import_ok=False, last_import_error=message[:200]
        )
        return -1
    with transaction.atomic():
        ScheduleBlock.objects.filter(calendar_sync=sync, end_time__gte=now - timedelta(days=1)).delete()
        ScheduleBlock.objects.bulk_create(
            [
                ScheduleBlock(
                    organization=sync.organization,
                    therapist=sync.therapist,
                    start_time=start,
                    end_time=end,
                    reason=ScheduleBlock.Reason.APPOINTMENT,
                    notes="Agenda pessoal (importada)",
                    calendar_sync=sync,
                )
                for start, end in busy
            ]
        )
        CalendarSync.objects.filter(pk=sync.pk).update(last_import_at=now, last_import_ok=True, last_import_error="")
    return len(busy)


def import_all(*, limit: int = 200) -> int:
    """Rodada periódica: atualiza todas as importações ativas."""

    count = 0
    for sync in CalendarSync.objects.filter(import_enabled=True).select_related("therapist", "organization")[:limit]:
        try:
            if import_busy(sync) >= 0:
                count += 1
        except Exception as exc:  # uma agenda com problema não para as outras
            logger.info("calendar_import_failed", extra={"reason": exc.__class__.__name__})
    return count
