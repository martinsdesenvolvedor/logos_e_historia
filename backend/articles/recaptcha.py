"""reCAPTCHA v3 (SiteVerify) e limitação de envios para formulários públicos.

Reutilizável: a view define `throttle_classes` e chama `require_human(token, ação)` antes de gravar qualquer coisa.
Falha sempre FECHADA: com a proteção ligada, dúvida, erro ou indisponibilidade recusam o envio.
Não existe modo de simulação aqui; os testes substituem `_siteverify`, a única função que acessa a rede.
Nunca registrar token, chave secreta ou dados do formulário.
"""
import hashlib
import json
import logging
from contextlib import contextmanager
from datetime import timedelta
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from django.conf import settings
from django.core.cache import caches
from django.core.files import locks
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import exceptions
from rest_framework.throttling import SimpleRateThrottle

from .admin_api.security import client_ip

logger = logging.getLogger(__name__)

VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify"
TOKEN_LIFETIME = timedelta(minutes=2)
CLOCK_SKEW = timedelta(seconds=60)
MAX_TOKEN_LENGTH = 4096


class RecaptchaRejected(exceptions.APIException):
    status_code = 400
    default_detail = "Não foi possível concluir a verificação de segurança. Sua mensagem não foi enviada; tente novamente."
    default_code = "recaptcha_rejected"


class RecaptchaUnavailable(exceptions.APIException):
    status_code = 503
    default_detail = "A verificação de segurança está indisponível no momento. Sua mensagem não foi enviada; tente novamente mais tarde."
    default_code = "recaptcha_unavailable"


@contextmanager
def _shared_lock():
    """Trava entre os processos do servidor, para contar tentativas sem corrida."""
    folder = Path(settings.CACHES["ratelimit"]["LOCATION"])
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / ".lock", "a+b") as handle:
        locks.lock(handle, locks.LOCK_EX)
        try:
            yield
        finally:
            locks.unlock(handle)


class _ClientThrottle(SimpleRateThrottle):
    """Limite por IP informado pelo nginx (X-Real-IP), nunca por X-Forwarded-For enviado pelo visitante."""

    @property
    def cache(self):
        return caches["ratelimit"]

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": client_ip(request)}

    def allow_request(self, request, view):
        with _shared_lock():
            return super().allow_request(request, view)


class ContactBurstThrottle(_ClientThrottle):
    scope = "contact_burst"


class ContactThrottle(_ClientThrottle):
    scope = "contact"


def _siteverify(token):
    """Única chamada externa. O IP e os campos do formulário não são enviados."""
    body = urlencode({"secret": settings.RECAPTCHA_SECRET_KEY, "response": token}).encode()
    with urlopen(VERIFY_URL, data=body, timeout=settings.RECAPTCHA_TIMEOUT) as response:
        return json.loads(response.read(20_000))


def _refuse(reason, error=RecaptchaRejected):
    logger.warning("reCAPTCHA recusou um envio: %s", reason)
    raise error()


def _first_use(token):
    with _shared_lock():
        return caches["ratelimit"].add("recaptcha:" + hashlib.sha256(token.encode()).hexdigest(), 1, 300)


def require_human(token, action):
    """Levanta RecaptchaRejected/RecaptchaUnavailable, ou retorna se o envio puder prosseguir."""
    if not settings.RECAPTCHA_ENABLED:
        return
    if not isinstance(token, str) or not token.strip() or len(token) > MAX_TOKEN_LENGTH:
        _refuse("token ausente ou malformado")
    if not settings.RECAPTCHA_SECRET_KEY or not settings.RECAPTCHA_ALLOWED_HOSTNAMES:
        _refuse("configuração incompleta (chave secreta ou hostnames)", RecaptchaUnavailable)
    if not _first_use(token):
        _refuse("token já utilizado")
    try:
        data = _siteverify(token)
    except (OSError, ValueError, HTTPException) as error:  # inclui timeout e erros HTTP
        _refuse(f"provedor indisponível ({type(error).__name__})", RecaptchaUnavailable)
    if not isinstance(data, dict):
        _refuse("resposta inesperada do provedor", RecaptchaUnavailable)
    # Acima da cota gratuita o SiteVerify pode responder success=true com nota fixa 0,9 e um aviso: não aceitar.
    if "quota" in json.dumps(data).lower():
        _refuse("cota do reCAPTCHA excedida", RecaptchaUnavailable)
    codes = data.get("error-codes") or []
    if any("secret" in str(code) for code in codes):
        _refuse("chave secreta ausente ou recusada pelo Google", RecaptchaUnavailable)
    if codes or data.get("success") is not True:
        _refuse("token inválido, expirado ou repetido")
    if data.get("action") != action:
        _refuse("ação diferente da esperada")
    if str(data.get("hostname", "")).lower() not in settings.RECAPTCHA_ALLOWED_HOSTNAMES:
        _refuse("hostname não autorizado")
    issued = parse_datetime(str(data.get("challenge_ts", "")))
    if issued is None or issued.tzinfo is None or not -CLOCK_SKEW <= timezone.now() - issued <= TOKEN_LIFETIME + CLOCK_SKEW:
        _refuse("token fora da validade")
    score = data.get("score")
    if isinstance(score, bool) or not isinstance(score, (int, float)) or score < settings.RECAPTCHA_MIN_SCORE:
        _refuse("pontuação insuficiente")
