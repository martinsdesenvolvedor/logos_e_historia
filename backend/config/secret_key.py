"""Regra da SECRET_KEY: o valor de desenvolvimento só existe com DJANGO_DEBUG=True."""
from django.core.exceptions import ImproperlyConfigured

DEV_KEY = "dev-only-insecure-key"
MIN_LENGTH = 32
PLACEHOLDERS = ("troque", "changeme", "django-insecure", "dev-")


def resolve_secret_key(value, debug):
    value = (value or "").strip()
    if debug:
        return value or DEV_KEY
    if len(value) < MIN_LENGTH or len(set(value)) < 5 or value.lower().startswith(PLACEHOLDERS):
        raise ImproperlyConfigured(
            f"Defina DJANGO_SECRET_KEY com um segredo próprio de pelo menos {MIN_LENGTH} caracteres "
            "(em desenvolvimento local, use DJANGO_DEBUG=True).")
    return value
