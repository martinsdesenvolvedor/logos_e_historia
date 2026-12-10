"""Sessões dos usuários do portal: uma por login/dispositivo (modelo UserSession).

A credencial é gerada com ``secrets`` e só o SHA-256 vai para o banco; o navegador a recebe em cookie HttpOnly,
inacessível ao JavaScript, e as requisições que alteram dados exigem o token CSRF do Django. Validade, inatividade,
revogação, conta desativada e troca de senha (``get_session_auth_hash``, o mesmo mecanismo das sessões do Django)
são verificadas no servidor a cada requisição. Independente do AdminSession (painel) e da sessão do Django Admin.

Parâmetros (settings): USER_SESSION_IDLE_TIMEOUT, USER_SESSION_MAX_AGE, USER_SESSION_COOKIE_NAME,
USER_SESSION_COOKIE_SECURE.
"""
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models.signals import post_save
from django.middleware.csrf import rotate_token
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from rest_framework.authentication import BaseAuthentication, SessionAuthentication
from rest_framework.exceptions import UnsupportedMediaType

from .models import UserSession

COOKIE_PATH = "/api/"
BACKGROUND_HEADER = "HTTP_X_CLIENT_ACTIVITY"  # "background" = requisição automática: não renova a inatividade
ACTIVITY_WRITE_INTERVAL = timedelta(minutes=5)
KEEP_EXPIRED = timedelta(days=30)


def _hash(key):
    return hashlib.sha256(key.encode()).hexdigest()


def device_label(user_agent):
    """Resumo do dispositivo (navegador · sistema); o User-Agent completo não é guardado."""
    agent = user_agent or ""
    browsers = (("Edg", "Edge"), ("OPR", "Opera"), ("Firefox", "Firefox"), ("CriOS", "Chrome"), ("Chrome", "Chrome"), ("Safari", "Safari"))
    systems = (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"), ("Mac OS", "macOS"), ("Linux", "Linux"))
    browser = next((name for mark, name in browsers if mark in agent), "Navegador")
    system = next((name for mark, name in systems if mark in agent), "dispositivo não identificado")
    return f"{browser} · {system}"


def issue(user, user_agent=""):
    """Cria uma sessão e devolve (sessão, chave). A chave original existe somente aqui e no cookie."""
    key = secrets.token_urlsafe(32)
    now = timezone.now()
    session = UserSession.objects.create(
        user=user, key_hash=_hash(key), auth_hash=user.get_session_auth_hash(), created_at=now, last_used_at=now,
        expires_at=now + timedelta(seconds=settings.USER_SESSION_MAX_AGE), device=device_label(user_agent),
    )
    UserSession.objects.filter(user=user, expires_at__lt=now - KEEP_EXPIRED).delete()
    return session, key


def revoke(session):
    """Revoga somente a sessão informada."""
    if session is not None:
        UserSession.objects.filter(pk=session.pk, revoked_at__isnull=True).update(revoked_at=timezone.now())


def revoke_all(user):
    """Revoga todas as sessões da conta (conta desativada; base para um futuro "Sair de todos os dispositivos")."""
    return UserSession.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=timezone.now())


def resolve(key, touch=True):
    """Sessão válida para a chave, ou None. Toda sessão reprovada é revogada e não volta a valer."""
    session = UserSession.objects.select_related("user").filter(key_hash=_hash(key), revoked_at__isnull=True).first()
    if session is None:
        return None
    now = timezone.now()
    idle = timedelta(seconds=settings.USER_SESSION_IDLE_TIMEOUT)
    user = session.user
    if (now >= session.expires_at or now - session.last_used_at >= idle or not user.is_active
            or not constant_time_compare(session.auth_hash, user.get_session_auth_hash())):
        revoke(session)
        return None
    if touch and now - session.last_used_at >= min(ACTIVITY_WRITE_INTERVAL, idle / 10):
        UserSession.objects.filter(pk=session.pk).update(last_used_at=now)
        session.last_used_at = now
    return session


def _set_cookie(response, value, max_age):
    response.set_cookie(settings.USER_SESSION_COOKIE_NAME, value, max_age=max_age, path=COOKIE_PATH,
                        secure=settings.USER_SESSION_COOKIE_SECURE, httponly=True, samesite="Lax")


def start(request, response, user):
    """Login/ativação: abre uma sessão nova para este navegador, sem tocar nas dos outros dispositivos."""
    previous = request.COOKIES.get(settings.USER_SESSION_COOKIE_NAME)
    if previous:  # novo login no mesmo navegador: a sessão anterior dele deixa de valer
        UserSession.objects.filter(key_hash=_hash(previous), revoked_at__isnull=True).update(revoked_at=timezone.now())
    session, key = issue(user, request.META.get("HTTP_USER_AGENT"))
    _set_cookie(response, key, settings.USER_SESSION_MAX_AGE)
    rotate_token(request)  # novo segredo CSRF a cada login; o middleware envia o cookie
    return session


def clear_cookie(response):
    _set_cookie(response, "", 0)


def require_json(request):
    """Login e ativação aceitam só JSON: um formulário de outro site não consegue enviá-lo (evita "login CSRF")."""
    if (request.content_type or "").split(";")[0].strip().lower() != "application/json":
        raise UnsupportedMediaType(request.content_type)


class UserSessionAuthentication(BaseAuthentication):
    def authenticate(self, request):
        key = request.COOKIES.get(settings.USER_SESSION_COOKIE_NAME)
        if not key or len(key) > 200:
            return None
        session = resolve(key, touch=request.META.get(BACKGROUND_HEADER, "").lower() != "background")
        if session is None:
            return None  # cookie vencido: conteúdo público continua acessível; rotas protegidas respondem 401
        SessionAuthentication().enforce_csrf(request)
        return session.user, session

    def authenticate_header(self, request):
        return "Cookie"


def _revoke_when_deactivated(sender, instance, raw=False, **kwargs):
    if not raw and not instance.is_active:
        revoke_all(instance)


def connect_signals():
    post_save.connect(_revoke_when_deactivated, sender=get_user_model(), dispatch_uid="user-sessions-deactivate")
