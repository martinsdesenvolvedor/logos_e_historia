"""Apoio aos testes: cliente autenticado por uma sessão real (UserSession + cookie)."""
from django.conf import settings
from rest_framework.test import APIClient

from . import user_sessions


def session_client(user, **headers):
    client = APIClient()
    _, key = user_sessions.issue(user)
    client.cookies[settings.USER_SESSION_COOKIE_NAME] = key
    if headers:
        client.credentials(**headers)
    return client
