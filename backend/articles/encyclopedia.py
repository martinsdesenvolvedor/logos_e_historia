"""API pública da Enciclopédia · Personagens históricos (somente registros publicados; relações filtradas sem N+1)."""
from django.db.models import Count, F, OuterRef, Prefetch, Q, Subquery
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .admin_api.serializers import cover_info
from .historical import date_payload, fold
from .models import (
    EVENT_RELATION_INVERSE, EditorialStatus, Event, EventArticle, EventBook, EventKind, EventPerson, EventReference, EventRelation, EventRelationKind, EventTheme,
    HistoricalPeriod, KnowledgeArea, Person, PersonArticle, PersonBook, PersonReference, PersonRelation, PersonTheme,
)
from .pagination import PublicPagination, stable
from .serializers import BookPublicSerializer

PUBLISHED = EditorialStatus.PUBLISHED


def period_info(period):
    if not period:
        return None
    return {"id": period.pk, "name": period.name, "slug": period.slug, "eyebrow": period.eyebrow or period.name.upper()}


def asset_image(asset, alt="", credit=""):
    """Imagem da biblioteca de mídia no formato público usado pelos cards (mesmo de cover_info)."""
    if not asset:
        return None
    probe = type("Probe", (), {"cover_asset": asset, "cover_alt": alt, "cover_credit": credit, "cover": None})()
    return cover_info(probe)


def person_card(person):
    return {
        "id": person.pk, "slug": person.slug, "name": person.name, "summary": person.summary, "featured": person.featured,
        "period": period_info(person.period), "areas": [a.name for a in person.areas.all()],
        "birth": date_payload(person, "birth"), "death": date_payload(person, "death"),
        "image": asset_image(person.cover_asset, person.cover_alt or person.name, person.cover_credit),
        "url": f"/personagens/{person.slug}",
    }


def format_reference(ref, locator=""):
    """Citação legível (sem inventar dados: só os campos cadastrados)."""
    parts = [ref.authors.strip().rstrip("."), ref.title.strip().rstrip(".")]
    if ref.container_title:
        parts.append(f"In: {ref.container_title.strip().rstrip('.')}")
    if ref.edition:
        parts.append(ref.edition.strip().rstrip("."))
    imprint = ", ".join(p for p in [": ".join(x for x in [ref.place, ref.publisher] if x), ref.year] if p)
    if imprint:
        parts.append(imprint)
    if ref.volume:
        parts.append(f"v. {ref.volume}")
    if locator or ref.pages:
        parts.append(f"p. {locator or ref.pages}")
    text = ". ".join(p for p in parts if p) + "."
    link = f"https://doi.org/{ref.doi}" if ref.doi and not ref.doi.startswith("http") else (ref.doi or ref.url)
    if ref.accessed_on and ref.url:
        text += f" Acesso em: {ref.accessed_on.strftime('%d/%m/%Y')}."
    return {"id": ref.pk, "text": text, "url": link or "", "kind": ref.get_kind_display(), "primary": ref.is_primary_source}


def with_timeline_marker(qs, field):
    """Marco autorizado do registro na Linha do tempo (subconsulta na mesma consulta: sem custo extra por página)."""
    from .models import TimelineEntry
    return qs.annotate(tl_marker=Subquery(TimelineEntry.objects.filter(**{field: OuterRef("pk")}, status=PUBLISHED).order_by("kind").values("kind")[:1]))


def timeline_marker(obj):
    """Data do marco visível do registro (para “Ver na linha do tempo”); None quando não há marco público."""
    kind = getattr(obj, "tl_marker", None)
    if not kind or obj.status != PUBLISHED:
        return None
    if isinstance(obj, Event):
        return date_payload(obj, "start") or date_payload(obj, "end")
    if kind == "death":
        return date_payload(obj, "death")
    return date_payload(obj, "birth") if kind == "birth" else (date_payload(obj, "birth") or date_payload(obj, "death"))


def person_queryset():
    return Person.objects.filter(status=PUBLISHED).select_related("period", "cover_asset").prefetch_related("areas")


def person_detail(person, with_relations=True):
    data = person_card(person)
    data.update({
        "alternative_names": [n.strip() for n in (person.alternative_names or "").splitlines() if n.strip()],
        "biography": person.biography, "historical_context": person.historical_context, "thought": person.thought,
        "contributions": person.contributions, "works": person.works, "legacy": person.legacy,
        "birth_place": person.birth_place, "death_place": person.death_place, "geographic_context": person.geographic_context,
        "image_kind": person.image_kind, "image_kind_label": person.get_image_kind_display(),
        "seo_title": person.seo_title, "seo_description": person.seo_description,
        "published_at": person.published_at, "updated_at": person.updated_at,
        "articles": [], "themes": [], "people": [], "books": [], "events": [], "references": {"cited": [], "primary": [], "further": []},
        "timeline": None, "documents": [],
    })
    if not with_relations or not person.pk:
        return data
    data["timeline"] = timeline_marker(person)
    from .documents import linked_documents
    data["documents"] = linked_documents(person_links__person=person, author_person=person)
    data["events"] = [{**event_card(link.event), "role": link.role} for link in getattr(person, "published_event_links", [])]
    data["articles"] = [{
        "id": link.article.pk, "slug": link.article.slug, "title": link.article.title, "excerpt": link.article.excerpt, "note": link.note,
        "theme": link.article.theme.name, "cover_image": cover_info(link.article),
    } for link in person.published_article_links]
    data["themes"] = [{"id": link.theme.pk, "slug": link.theme.slug, "name": link.theme.name, "note": link.note, "cover_image": cover_info(link.theme)} for link in person.theme_links.all()]
    data["people"] = [{**person_card(link.related), "note": link.note} for link in person.published_relation_links]
    data["books"] = [{**BookPublicSerializer(link.book).data, "note": link.note} for link in person.active_book_links]
    for link in person.reference_links.all():
        data["references"][link.role].append({**format_reference(link.reference, link.locator), "note": link.note})
    return data


def detail_queryset():
    return person_queryset().prefetch_related(
        Prefetch("article_links", queryset=PersonArticle.objects.filter(article__status="published").select_related("article", "article__theme", "article__cover_asset"), to_attr="published_article_links"),
        Prefetch("theme_links", queryset=PersonTheme.objects.select_related("theme", "theme__cover_asset")),
        Prefetch("relation_links", queryset=PersonRelation.objects.filter(related__status=PUBLISHED).select_related("related", "related__period", "related__cover_asset").prefetch_related("related__areas"), to_attr="published_relation_links"),
        Prefetch("book_links", queryset=PersonBook.objects.filter(book__active=True).select_related("book", "book__cover_asset"), to_attr="active_book_links"),
        Prefetch("reference_links", queryset=PersonReference.objects.select_related("reference")),
        Prefetch("event_links", queryset=EventPerson.objects.filter(event__status=PUBLISHED).select_related("event", "event__period", "event__cover_asset").order_by("event__start_sort", "event__title"), to_attr="published_event_links"),
    )


class PersonList(generics.ListAPIView):
    """/api/people/?q=&periodo=<slug>&area=<slug>&ordem=destaque|alfabetica|recentes&page=&page_size="""
    permission_classes = [permissions.AllowAny]
    pagination_class = PublicPagination

    def get_queryset(self):
        p = self.request.query_params
        qs = person_queryset()
        term = fold(p.get("q", "").strip()[:100])
        if term:
            for word in term.split():
                qs = qs.filter(search_text__contains=word)
        if p.get("periodo"):
            qs = qs.filter(period__slug=p["periodo"])
        if p.get("area"):
            qs = qs.filter(areas__slug=p["area"]).distinct()
        order = {"alfabetica": ["name"], "recentes": ["-published_at", "name"]}.get(p.get("ordem"), ["-featured", "name"])
        return stable(qs.order_by(*order))

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response([person_card(p) for p in page])


class PersonDetail(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        return Response(person_detail(get_object_or_404(with_timeline_marker(detail_queryset(), "person"), slug=slug)))


class PeriodList(APIView):
    """Períodos com a contagem real de personagens publicados (para filtros e “Explore por período”)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        rows = HistoricalPeriod.objects.select_related("cover_asset").annotate(
            people_count=Count("people", filter=Q(people__status=PUBLISHED), distinct=True), events_count=Count("events", filter=Q(events__status=PUBLISHED), distinct=True))
        return Response([{**period_info(p), "description": p.description, "start_year": p.start_year, "end_year": p.end_year, "people_count": p.people_count,
                          "events_count": p.events_count, "image": asset_image(p.cover_asset, p.name)} for p in rows])


class AreaList(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        rows = KnowledgeArea.objects.annotate(people_count=Count("people", filter=Q(people__status=PUBLISHED)))
        return Response([{"id": a.pk, "name": a.name, "slug": a.slug, "people_count": a.people_count} for a in rows])


# ---------------------------------------------------------------- Eventos históricos
def event_range(event):
    """Texto do intervalo: “1517 – 1555”, “século XVI”, “c. 325”; vazio se as datas forem desconhecidas."""
    start, end = date_payload(event, "start"), date_payload(event, "end")
    labels = [d["label"] for d in (start, end) if d]
    if len(labels) == 2 and labels[0] == labels[1]:
        labels = labels[:1]
    return " – ".join(labels)


def event_card(event):
    return {
        "id": event.pk, "slug": event.slug, "title": event.title, "summary": event.summary, "featured": event.featured,
        "kind": event.kind, "kind_label": event.get_kind_display(), "period": period_info(event.period),
        "start": date_payload(event, "start"), "end": date_payload(event, "end"), "range": event_range(event),
        "image": asset_image(event.cover_asset, event.cover_alt or event.title, event.cover_credit), "url": f"/eventos/{event.slug}",
    }


def event_queryset():
    return Event.objects.filter(status=PUBLISHED).select_related("period", "cover_asset").prefetch_related("areas")


def event_relations(event):
    """Relações entre eventos nos dois sentidos, sem duplicar: as declaradas no próprio evento prevalecem;
    as declaradas no outro evento aparecem com o tipo inverso (antecedente ↔ consequência)."""
    labels = dict(EventRelationKind.choices)
    out, seen = [], set()
    for link in event.published_relation_links:
        seen.add(link.related_id)
        out.append({**event_card(link.related), "relation": link.kind, "relation_label": labels[link.kind], "note": link.note})
    for link in event.published_incoming_links:
        if link.event_id in seen:
            continue
        seen.add(link.event_id)
        kind = EVENT_RELATION_INVERSE[link.kind]
        out.append({**event_card(link.event), "relation": kind, "relation_label": labels[kind], "note": ""})
    return out


def event_detail(event, with_relations=True):
    data = event_card(event)
    data.update({
        "historical_context": event.historical_context, "causes": event.causes, "development": event.development,
        "consequences": event.consequences, "significance": event.significance, "location": event.location,
        "geographic_context": event.geographic_context, "areas": [a.name for a in event.areas.all()] if event.pk else [],
        "image_kind": event.image_kind, "image_kind_label": event.get_image_kind_display(),
        "seo_title": event.seo_title, "seo_description": event.seo_description, "published_at": event.published_at, "updated_at": event.updated_at,
        "people": [], "events": [], "articles": [], "themes": [], "books": [], "references": {"cited": [], "primary": [], "further": []},
        "timeline": None, "documents": [],
    })
    if not with_relations or not event.pk:
        return data
    data["timeline"] = timeline_marker(event)
    from .documents import linked_documents
    data["documents"] = linked_documents(event_links__event=event, origin_event=event)
    data["people"] = [{**person_card(link.person), "role": link.role, "note": link.note} for link in event.published_person_links]
    data["events"] = event_relations(event)
    data["articles"] = [{
        "id": link.article.pk, "slug": link.article.slug, "title": link.article.title, "excerpt": link.article.excerpt, "note": link.note,
        "theme": link.article.theme.name, "cover_image": cover_info(link.article),
    } for link in event.published_article_links]
    data["themes"] = [{"id": link.theme.pk, "slug": link.theme.slug, "name": link.theme.name, "note": link.note, "cover_image": cover_info(link.theme)} for link in event.theme_links.all()]
    data["books"] = [{**BookPublicSerializer(link.book).data, "note": link.note} for link in event.active_book_links]
    for link in event.reference_links.all():
        data["references"][link.role].append({**format_reference(link.reference, link.locator), "note": link.note})
    return data


def event_detail_prefetches():
    linked = Event.objects.filter(status=PUBLISHED).select_related("period", "cover_asset")
    return (
        Prefetch("person_links", queryset=EventPerson.objects.filter(person__status=PUBLISHED).select_related("person", "person__period", "person__cover_asset").prefetch_related("person__areas"), to_attr="published_person_links"),
        Prefetch("relation_links", queryset=EventRelation.objects.filter(related__status=PUBLISHED).prefetch_related(Prefetch("related", queryset=linked)), to_attr="published_relation_links"),
        Prefetch("related_from", queryset=EventRelation.objects.filter(event__status=PUBLISHED).prefetch_related(Prefetch("event", queryset=linked)), to_attr="published_incoming_links"),
        Prefetch("article_links", queryset=EventArticle.objects.filter(article__status="published").select_related("article", "article__theme", "article__cover_asset"), to_attr="published_article_links"),
        Prefetch("theme_links", queryset=EventTheme.objects.select_related("theme", "theme__cover_asset")),
        Prefetch("book_links", queryset=EventBook.objects.filter(book__active=True).select_related("book", "book__cover_asset"), to_attr="active_book_links"),
        Prefetch("reference_links", queryset=EventReference.objects.select_related("reference")),
    )


class EventList(generics.ListAPIView):
    """/api/events/?q=&periodo=<slug>&tipo=<kind>&destaque=1&ordem=recentes|cronologia&page=&page_size=
    “cronologia” ordena pela data histórica de início (desconhecidas ao final); “recentes”, pela publicação no portal."""
    permission_classes = [permissions.AllowAny]
    pagination_class = PublicPagination

    def get_queryset(self):
        p = self.request.query_params
        qs = event_queryset()
        for word in fold(p.get("q", "").strip()[:100]).split():
            qs = qs.filter(search_text__contains=word)
        if p.get("periodo"):
            qs = qs.filter(period__slug=p["periodo"])
        if p.get("tipo") in EventKind.values:
            qs = qs.filter(kind=p["tipo"])
        if p.get("destaque") in {"1", "true"}:
            qs = qs.filter(featured=True)
        if p.get("ordem") == "cronologia":
            order = [F("start_sort").asc(nulls_last=True), "title"]
        else:
            order = ["-published_at", "title"]
        return stable(qs.order_by(*order))

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response([event_card(e) for e in page])


class EventDetail(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        return Response(event_detail(get_object_or_404(with_timeline_marker(event_queryset().prefetch_related(*event_detail_prefetches()), "event"), slug=slug)))


class EventKindList(APIView):
    """Tipos de acontecimento com a contagem real de eventos publicados (para o filtro)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        counts = dict(Event.objects.filter(status=PUBLISHED).values_list("kind").annotate(n=Count("id")))
        return Response([{"value": value, "label": label, "count": counts.get(value, 0)} for value, label in EventKind.choices])
