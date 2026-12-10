"""Segurança administrativa: limitação de tentativas de login e autorização administrativa (AdminSession).

Parâmetros configuráveis em settings (variáveis de ambiente): LOGIN_MAX_FAILURES, LOGIN_FAILURE_WINDOW,
ADMIN_SESSION_MAX_AGE, ADMIN_SESSION_IDLE_TIMEOUT.
"""
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.permissions import BasePermission
from rest_framework.throttling import SimpleRateThrottle

from ..models import AdminSession, LoginAttempt

User = get_user_model()
SESSION_HEADER = "HTTP_X_ADMIN_SESSION"
BACKGROUND_HEADER = "HTTP_X_CLIENT_ACTIVITY"  # "background" = requisição automática (autosave), não conta como atividade humana
ACTIVITY_WRITE_INTERVAL = timedelta(seconds=20)


# ---------- limitação de tentativas de login ----------
def client_ip(request):
    """IP do cliente. O nginx sobrescreve X-Real-IP; o backend não é publicado diretamente."""
    return (request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR") or "")[:45]


def _email_hash(email):
    return hashlib.sha256((email or "").strip().lower().encode()).hexdigest()


def login_retry_after(request, email):
    """Segundos até nova tentativa permitida, ou 0. Bloqueio por (e-mail, IP) e limite maior por IP:
    um atacante em outro IP não bloqueia o usuário legítimo."""
    window = timedelta(seconds=settings.LOGIN_FAILURE_WINDOW)
    since = timezone.now() - window
    ip = client_ip(request)
    pair = LoginAttempt.objects.filter(email_hash=_email_hash(email), ip=ip, created_at__gte=since).order_by("created_at")
    per_ip = LoginAttempt.objects.filter(ip=ip, created_at__gte=since)
    over = None
    if pair.count() >= settings.LOGIN_MAX_FAILURES:
        over = pair.first().created_at
    elif per_ip.count() >= settings.LOGIN_MAX_FAILURES * 6:
        over = per_ip.order_by("created_at").first().created_at
    if over is None:
        return 0
    return max(1, int((over + window - timezone.now()).total_seconds()))


def record_login_failure(request, email):
    LoginAttempt.objects.create(email_hash=_email_hash(email), ip=client_ip(request))
    if secrets.randbelow(20) == 0:  # limpeza ocasional
        LoginAttempt.objects.filter(created_at__lt=timezone.now() - timedelta(days=1)).delete()


def clear_login_failures(request, email):
    LoginAttempt.objects.filter(email_hash=_email_hash(email), ip=client_ip(request)).delete()


class TooManyAttempts(exceptions.Throttled):
    def __init__(self, wait):
        super().__init__(wait=wait)
        minutes = max(1, -(-int(wait) // 60))
        self.detail = exceptions.ErrorDetail(f"Muitas tentativas. Tente novamente em cerca de {minutes} minuto(s).", code="throttled")


# ---------- autorização administrativa ----------
def _hash_key(key):
    return hashlib.sha256(key.encode()).hexdigest()


def can_access_admin(user):
    """Staff ativo que seja superusuário ou possua alguma permissão do app de conteúdo."""
    if not (user and user.is_authenticated and user.is_active and user.is_staff):
        return False
    return user.is_superuser or any(p.startswith("articles.") or p.startswith("admin.") for p in user.get_all_permissions())


def start_session(request, user):
    """Cria uma autorização administrativa e devolve a chave (exibida uma única vez)."""
    key = secrets.token_urlsafe(32)
    now = timezone.now()
    AdminSession.objects.create(
        user=user, key_hash=_hash_key(key), created_at=now, last_activity_at=now,
        expires_at=now + timedelta(seconds=settings.ADMIN_SESSION_MAX_AGE),
        ip=client_ip(request), user_agent=(request.META.get("HTTP_USER_AGENT") or "")[:200],
    )
    AdminSession.objects.filter(user=user, expires_at__lt=now - timedelta(days=2)).delete()
    return key


def revoke_sessions(user, except_pk=None):
    qs = AdminSession.objects.filter(user=user, revoked_at__isnull=True)
    if except_pk:
        qs = qs.exclude(pk=except_pk)
    return qs.update(revoked_at=timezone.now())


def revoke_presented_session(request):
    """Logout do site: encerra apenas a autorização administrativa deste navegador, se ele enviou a chave."""
    key = request.META.get(SESSION_HEADER, "")
    if key:
        AdminSession.objects.filter(user=request.user, key_hash=_hash_key(key), revoked_at__isnull=True).update(revoked_at=timezone.now())


class AdminSessionError(exceptions.AuthenticationFailed):
    """401 com {"detail", "code"} para o painel distinguir expiração, inatividade e revogação."""

    def __init__(self, message, code="admin_session_required"):
        super().__init__({"detail": message, "code": code})


def validate_session(request):
    """Valida expiração, inatividade e revogação no backend. Retorna a AdminSession."""
    key = request.META.get(SESSION_HEADER, "")
    if not key:
        raise AdminSessionError("Autorização administrativa necessária.", code="admin_session_required")
    session = AdminSession.objects.filter(key_hash=_hash_key(key), user_id=request.user.pk).first()
    now = timezone.now()
    if session is None or session.revoked_at is not None:
        raise AdminSessionError("Autorização administrativa inválida ou revogada.", code="admin_session_revoked")
    if now >= session.expires_at:
        raise AdminSessionError("A autorização administrativa expirou (limite de duração).", code="admin_session_expired")
    if now - session.last_activity_at > timedelta(seconds=settings.ADMIN_SESSION_IDLE_TIMEOUT):
        raise AdminSessionError("A autorização administrativa expirou por inatividade.", code="admin_session_idle")
    if request.META.get(BACKGROUND_HEADER, "").lower() != "background" and now - session.last_activity_at > ACTIVITY_WRITE_INTERVAL:
        AdminSession.objects.filter(pk=session.pk).update(last_activity_at=now)
        session.last_activity_at = now
    return session


class AdminAccess(BasePermission):
    """Staff ativo + autorização administrativa válida + permissão de modelo do Django para o método."""

    message = "Você não tem permissão para esta operação."
    ACTIONS = {"GET": "view", "HEAD": "view", "OPTIONS": "view", "POST": "add", "PUT": "change", "PATCH": "change", "DELETE": "delete"}

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_active and user.is_staff):
            return False
        request.admin_session = validate_session(request)
        perm_model = getattr(view, "perm_model", None)
        if perm_model is None:
            return True
        required = self.required_permissions(request, view)
        return all(user.has_perm(p) for p in required)

    def required_permissions(self, request, view):
        app, model = view.perm_model
        action_perms = getattr(view, "action_perms", {}) or {}
        action = getattr(view, "action", None)
        if action in action_perms:
            return action_perms[action]
        return [f"{app}.{self.ACTIONS.get(request.method, 'change')}_{model}"]


class AdminThrottle(SimpleRateThrottle):
    scope = "admin"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": request.user.pk if request.user.is_authenticated else self.get_ident(request)}


class UploadThrottle(AdminThrottle):
    scope = "admin_upload"
