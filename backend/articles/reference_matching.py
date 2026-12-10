"""Comparação de referências acadêmicas: identifica cadastros idênticos ou semelhantes sem unir nem alterar nenhum registro.

Duas fontes são IDÊNTICAS quando todos os dados que as identificam (autoria, título, obra/periódico, edição, editora, local, ano,
volume, páginas, DOI e endereço) coincidem depois de normalizados (sem acentos, caixa, pontuação e marcas como "1ª" e "ed.").
São SEMELHANTES quando a autoria e o título principal coincidem, mas algum outro dado difere: costuma ser outra edição, tradução ou
volume da mesma obra, que é um cadastro legítimo. O ``kind`` e as anotações internas não entram na comparação.
"""
import re

from django.db import connection

from .historical import fold

KEY_FIELDS = ("authors", "title", "container_title", "edition", "publisher", "place", "year", "volume", "pages", "doi", "url")
LOCK_ID = 7_201_209  # trava consultiva de cadastro: dois envios simultâneos não passam juntos pela verificação


def _words(value):
    return re.sub(r"[^a-z0-9]+", " ", fold(value)).strip()


def _edition(value):
    text = _words(str(value or "").replace("ª", "").replace("º", ""))
    return " ".join(w for w in text.split() if w not in ("ed", "edicao"))


def _url(value):
    text = fold(value).strip().rstrip("/")
    return re.sub(r"^https?://(www\.)?", "", text)


def _value(data, name):
    return (data.get(name) if isinstance(data, dict) else getattr(data, name, "")) or ""


def normalized_key(data):
    """Dados comparáveis normalizados (tupla). ``data`` pode ser um dicionário ou um objeto com os campos."""
    parts = []
    for name in KEY_FIELDS:
        value = _value(data, name)
        parts.append(_edition(value) if name == "edition" else _url(value) if name == "url" else _words(value))
    return tuple(parts)


def _work(data):
    """Autoria + título principal (antes do subtítulo): identifica a obra, não a edição."""
    return _words(_value(data, "authors")), _words(str(_value(data, "title")).partition(":")[0])


def find_matches(data, exclude_pk=None):
    """(idênticas, semelhantes): registros já cadastrados em relação aos dados informados."""
    from .models import AcademicReference

    key, work = normalized_key(data), _work(data)
    if not work[1]:
        return [], []
    exact, similar = [], []
    queryset = AcademicReference.objects.all()
    if exclude_pk:
        queryset = queryset.exclude(pk=exclude_pk)
    for ref in queryset.order_by("pk"):
        if _work(ref) != work:
            continue
        (exact if normalized_key(ref) == key else similar).append(ref)
    return exact, similar


def lock_creation():
    """Dentro de uma transação, serializa os cadastros de referências (PostgreSQL); em outros bancos não faz nada."""
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [LOCK_ID])
