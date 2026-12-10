"""Linha do tempo (Etapa C): marcos editoriais (TimelineEntry, migration 0014) que apontam para Eventos e Personagens já
cadastrados. Nenhuma data é copiada: a posição vem sempre do registro original. Um marco só é público quando autorizado,
com o registro original publicado e a data correspondente conhecida.

Cada marco ocupa um intervalo cronológico [lo, hi] em chaves do mesmo formato de `sort_key` (ano astronômico × 10000 + mês × 100
+ dia; sem ano zero). O intervalo respeita a precisão (século e década cobrem todo o intervalo, ano cobre o ano inteiro) e a
incerteza (“c.” amplia ± 10 anos). Registros sem nenhuma data conhecida não são posicionados.

Ordenação estável: chave de início, título, tipo e id — marcos simultâneos aparecem sempre na mesma ordem.
"""
from django.db.models import BigIntegerField, Case, CharField, F, IntegerField, Q, Value, When
from django.db.models.functions import Coalesce
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .encyclopedia import PUBLISHED, asset_image, event_card, period_info, person_card
from .historical import APPROX_MARGIN, date_payload, fold
from .models import Article, Book, Event, EventArticle, EventBook, EventKind, HistoricalPeriod, Person, PersonArticle, PersonBook, TimelineEntry
from .pagination import PublicPagination
from .serializers import BookPublicSerializer

YEAR = 10000
SPAN = {"century": 100 * YEAR - 1, "decade": 10 * YEAR - 1, "year": YEAR - 1, "month": 99, "day": 0}
PERSON = "person"


def astro(year):
    """Ano histórico (sem zero) → ano astronômico: 1 a.C. → 0."""
    return year if year > 0 else year + 1


def historical_year(astro_year):
    return astro_year if astro_year > 0 else astro_year - 1


def century_years(n):
    """Século n (negativo = a.C.) → (primeiro ano, último ano) históricos."""
    if n > 0:
        return (n - 1) * 100 + 1, n * 100
    n = -n
    return -(n * 100), -((n - 1) * 100 + 1)


def century_of(year):
    n = (abs(year) - 1) // 100 + 1
    return n if year > 0 else -n


def _signed_int(value):
    try:
        number = int(str(value).strip())
    except (TypeError, ValueError):
        return None
    return number or None  # não existe ano (nem século) zero


def _end_of(prefix):
    """Fim da faixa coberta pela data <prefix>, conforme a precisão (e a incerteza)."""
    whens = [When(**{f"{prefix}_precision": p}, then=F(f"{prefix}_sort") + span) for p, span in SPAN.items()]
    base = Case(*whens, default=F(f"{prefix}_sort"), output_field=BigIntegerField())
    return base + Case(When(**{f"{prefix}_approx": True}, then=Value(APPROX_MARGIN * YEAR)), default=Value(0), output_field=BigIntegerField())


def _start_of(prefix):
    return F(f"{prefix}_sort") - Case(When(**{f"{prefix}_approx": True}, then=Value(APPROX_MARGIN * YEAR)), default=Value(0), output_field=BigIntegerField())


ENTRY = TimelineEntry.Kind
PERSON_KINDS = [k.value for k in TimelineEntry.PERSON_KINDS]
TIPOS = {"personagem": PERSON_KINDS, "nascimento": [ENTRY.BIRTH], "falecimento": [ENTRY.DEATH]}
KIND_LABELS = {ENTRY.BIRTH: "Nascimento", ENTRY.DEATH: "Falecimento", ENTRY.LIFE: "Personagem"}


def _by_kind(event, birth, death, life, output=BigIntegerField()):
    return Case(When(kind=ENTRY.EVENT, then=event), When(kind=ENTRY.BIRTH, then=birth), When(kind=ENTRY.DEATH, then=death),
                When(kind=ENTRY.LIFE, then=life), default=Value(None), output_field=output)


def annotate_entries(qs):
    """Posição cronológica de cada marco, lida sempre do registro original (nada é copiado):
    evento → início (ou término); nascimento → nascimento; falecimento → falecimento; vida → nascimento a falecimento.
    key = chave de ordenação; lo/hi = faixa coberta, considerando precisão e incerteza."""
    ev, b, d = "event__start", "person__birth", "person__death"
    return qs.annotate(
        tl_key=_by_kind(Coalesce(f"{ev}_sort", "event__end_sort"), F(f"{b}_sort"), F(f"{d}_sort"), Coalesce(f"{b}_sort", f"{d}_sort")),
        tl_lo=_by_kind(Coalesce(_start_of(ev), _start_of("event__end")), _start_of(b), _start_of(d), Coalesce(_start_of(b), _start_of(d))),
        tl_hi=_by_kind(Coalesce(_end_of("event__end"), _end_of(ev)), _end_of(b), _end_of(d), Coalesce(_end_of(d), _end_of(b))),
        tl_title=Coalesce("event__title", "person__name", output_field=CharField()),
        tl_rank=Case(When(kind=ENTRY.EVENT, then=Value(0)), When(kind=ENTRY.DEATH, then=Value(2)), default=Value(1), output_field=IntegerField()),
    )


def public_entries():
    """Marcos visíveis: apresentação autorizada + registro original publicado + data conhecida (despublicar o original oculta o marco)."""
    qs = TimelineEntry.objects.filter(status=PUBLISHED).filter(Q(kind=ENTRY.EVENT, event__status=PUBLISHED) | Q(kind__in=PERSON_KINDS, person__status=PUBLISHED))
    return annotate_entries(qs)


def filter_entries(qs, params, with_range=True):
    """Filtros comuns (site e pré-visualização do painel): q, periodo, area, tipo e intervalo de anos. Só marcos com data conhecida."""
    qs = qs.filter(tl_key__isnull=False)
    for word in fold(params.get("q", "").strip()[:100]).split():
        qs = qs.filter(Q(event__search_text__contains=word) | Q(person__search_text__contains=word))
    if params.get("periodo"):
        qs = qs.filter(Q(event__period__slug=params["periodo"]) | Q(person__period__slug=params["periodo"]))
    if params.get("area"):
        qs = qs.filter(Q(event_id__in=Event.objects.filter(areas__slug=params["area"]).values("pk"))
                       | Q(person_id__in=Person.objects.filter(areas__slug=params["area"]).values("pk")))
    tipo = params.get("tipo", "")
    if tipo in TIPOS:
        qs = qs.filter(kind__in=TIPOS[tipo])
    elif tipo in EventKind.values:
        qs = qs.filter(kind=ENTRY.EVENT, event__kind=tipo)
    if with_range:
        lo, hi = year_range(params)
        if lo is not None:
            qs = qs.filter(tl_hi__gte=lo)
        if hi is not None:
            qs = qs.filter(tl_lo__lte=hi)
    return qs


def ordered(qs, params):
    """Ordem cronológica estável (destaques e prioridade não interferem): chave, título, tipo de marco e id."""
    desc = params.get("ordem") == "recentes"
    return qs.order_by(*(["-tl_key", "-tl_title", "-tl_rank", "-pk"] if desc else ["tl_key", "tl_title", "tl_rank", "pk"]))


def with_sources(qs):
    return qs.select_related("event__period", "event__cover_asset", "person__period", "person__cover_asset").prefetch_related("event__areas", "person__areas")


def year_range(params):
    """?seculo=16 (−1 = século I a.C.) ou ?de=&ate= (anos históricos, negativos = a.C.) → chaves (lo, hi)."""
    seculo = _signed_int(params.get("seculo"))
    de, ate = _signed_int(params.get("de")), _signed_int(params.get("ate"))
    if seculo:
        de, ate = century_years(seculo)
    lo = astro(de) * YEAR if de else None
    hi = astro(ate) * YEAR + YEAR - 1 if ate else None
    return lo, hi


def _range_label_of(a, b):
    labels = [d["label"] for d in (a, b) if d]
    if len(labels) == 2 and labels[0] == labels[1]:
        labels = labels[:1]
    return " – ".join(labels), a, b


def _range_label(obj, first, last):
    return _range_label_of(date_payload(obj, first), date_payload(obj, last))


def timeline_item(entry):
    """Marco no formato público. `id`/`slug`/`url` identificam o registro original; `entry` identifica o marco
    (um personagem pode ter dois marcos: nascimento e falecimento). `featured`/`priority` são do marco."""
    common = {"entry": entry.pk, "marker": entry.kind, "featured": entry.featured, "priority": entry.priority}
    if entry.kind != ENTRY.EVENT:
        obj = entry.person
        card = person_card(obj)
        a, b = date_payload(obj, "birth"), date_payload(obj, "death")
        if entry.kind == ENTRY.BIRTH:
            a, b = a, None
        elif entry.kind == ENTRY.DEATH:
            a, b = None, b
        rng, _, _ = _range_label_of(a, b)
        marker = a or b
        label = marker["label"] if (a or entry.kind == ENTRY.DEATH) else f"m. {marker['label']}"
        return {
            "type": PERSON, "type_label": KIND_LABELS[entry.kind], "kind": PERSON, "id": obj.pk, "slug": obj.slug, "title": obj.name, "summary": obj.summary,
            "image": card["image"], "period": card["period"], "areas": card["areas"], "url": card["url"],
            "date": {"label": label, "range": rng, "precision": marker["precision"], "approx": bool(marker["approx"]), "interval": bool(a and b)},
            "start": a, "end": b, **common,
        }
    obj = entry.event
    card = event_card(obj)
    rng, a, b = _range_label(obj, "start", "end")
    marker = a or b
    return {
        "type": "event", "type_label": card["kind_label"], "kind": obj.kind, "id": obj.pk, "slug": obj.slug, "title": obj.title, "summary": obj.summary,
        "image": card["image"], "period": card["period"], "areas": [x.name for x in obj.areas.all()], "url": card["url"],
        "date": {"label": marker["label"], "range": rng, "precision": marker["precision"], "approx": bool(marker["approx"]), "interval": bool(a and b and rng != marker["label"])},
        "start": a, "end": b, **common,
    }


def related_for(event_ids, person_ids):
    """Coluna lateral: somente vínculos reais e publicados dos marcos da página (nada é inferido)."""
    people = (Person.objects.filter(status=PUBLISHED, event_links__event_id__in=event_ids)
              .select_related("period", "cover_asset").prefetch_related("areas").distinct().order_by("name")[:4])
    events = (Event.objects.filter(status=PUBLISHED, person_links__person_id__in=person_ids)
              .select_related("period", "cover_asset").distinct().order_by("start_sort", "title")[:4])
    article_ids = set(EventArticle.objects.filter(event_id__in=event_ids).values_list("article_id", flat=True))
    article_ids |= set(PersonArticle.objects.filter(person_id__in=person_ids).values_list("article_id", flat=True))
    articles = Article.objects.filter(pk__in=article_ids, status="published").select_related("theme", "cover_asset").order_by("-published_at", "pk")[:4]
    book_ids = set(EventBook.objects.filter(event_id__in=event_ids).values_list("book_id", flat=True))
    book_ids |= set(PersonBook.objects.filter(person_id__in=person_ids).values_list("book_id", flat=True))
    books = Book.objects.filter(pk__in=book_ids, active=True).select_related("cover_asset").order_by("title", "pk")[:3]
    from .admin_api.serializers import cover_info
    return {
        "people": [person_card(p) for p in people],
        "events": [event_card(e) for e in events],
        "articles": [{"id": a.pk, "slug": a.slug, "title": a.title, "theme": a.theme.name, "cover_image": cover_info(a), "url": f"/artigos/{a.slug}"} for a in articles],
        "books": BookPublicSerializer(books, many=True).data,
    }


def page_payload(entries):
    """Itens e coluna lateral de uma página de marcos já carregados com with_sources()."""
    event_ids = [e.event_id for e in entries if e.event_id]
    person_ids = [e.person_id for e in entries if e.person_id]
    return [timeline_item(e) for e in entries], related_for(event_ids, person_ids)


class TimelineView(APIView):
    """/api/timeline/?q=&periodo=&area=&tipo=<kind|personagem|nascimento|falecimento>&seculo=&de=&ate=&ordem=recentes&page=&page_size=

    Página de marcos autorizados (registro original publicado e data conhecida) em ordem cronológica estável,
    com o bloco `related` (conteúdos vinculados aos marcos da página) para a coluna lateral."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        p = request.query_params
        qs = ordered(with_sources(filter_entries(public_entries(), p)), p)
        paginator = PublicPagination()
        paginator.page_size = 20
        page = paginator.paginate_queryset(qs, request, view=self)
        items, related = page_payload(page)
        response = paginator.get_paginated_response(items)
        response.data["related"] = related
        return response


def scale_payload(base, params):
    """Navegação: séculos (e décadas do século escolhido) com marcos, marcos sem data e períodos. Lê só as chaves."""
    keys = list(filter_entries(base, params, with_range=False).values_list("tl_key", flat=True))
    years = [historical_year(k // YEAR) for k in keys]
    centuries = {}
    for y in years:
        centuries[century_of(y)] = centuries.get(century_of(y), 0) + 1
    data = {"total": len(keys), "centuries": [{"century": c, "count": n, "from": century_years(c)[0], "to": century_years(c)[1]} for c, n in sorted(centuries.items())]}
    seculo = _signed_int(params.get("seculo"))
    if seculo:
        first, last = century_years(seculo)
        decades = {}
        for y in years:
            if first <= y <= last:
                d = y - y % 10 if y > 0 else -((-y) - (-y) % 10)
                decades[d] = decades.get(d, 0) + 1
        data["decades"] = [{"decade": d, "count": n} for d, n in sorted(decades.items())]
    data["undated"] = base.filter(tl_key__isnull=True).count()  # transparência: marcos autorizados que não são posicionados por falta de data
    counts = {}
    for period_id in filter_entries(base, {}, with_range=False).annotate(tl_period=Coalesce("event__period_id", "person__period_id")).values_list("tl_period", flat=True):
        if period_id:
            counts[period_id] = counts.get(period_id, 0) + 1
    periods = HistoricalPeriod.objects.filter(pk__in=counts).select_related("cover_asset").order_by("order", "start_year", "name")
    data["periods"] = [{**period_info(x), "description": x.description, "start_year": x.start_year, "end_year": x.end_year, "count": counts[x.pk],
                        "image": asset_image(x.cover_asset, x.name)} for x in periods]
    return data


class TimelineScaleView(APIView):
    """/api/timeline/scale/ — navegação complementar; mesmos filtros da cronologia, exceto o intervalo de anos."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(scale_payload(public_entries(), request.query_params))
