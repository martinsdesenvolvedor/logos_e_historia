"""API pública do Glossário (Etapa D): somente termos publicados; relações filtradas (só o publicado e disponível), sem N+1.

Ordem alfabética do português: `sort_key` (minúsculas, sem acentos) — “Ágape” fica junto de “Agostinianismo”, não no fim.
Navegação A–Z por `initial` (acentos ignorados: Ágape → A, Êxodo → E). Pesquisa sem acentos em termo, nomes alternativos,
sinônimos, definição breve e explicação (campo normalizado `search_text`).
"""
from string import ascii_uppercase

from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .admin_api.serializers import cover_info
from .encyclopedia import PUBLISHED, asset_image, event_card, format_reference, period_info, person_card
from .historical import fold
from .models import (
    Article, GlossaryArticle, GlossaryBook, GlossaryEvent, GlossaryPerson, GlossaryReference, GlossaryRelation, GlossaryTerm, GlossaryTheme,
    HistoricalPeriod, KnowledgeArea,
)
from .pagination import PublicPagination, stable
from .serializers import BookPublicSerializer

LETTERS = list(ascii_uppercase)


def term_queryset():
    return GlossaryTerm.objects.filter(status=PUBLISHED).select_related("period", "cover_asset").prefetch_related("areas")


def term_card(term):
    areas = list(term.areas.all()) if term.pk else []
    return {
        "id": term.pk, "slug": term.slug, "term": term.term, "summary": term.summary, "featured": term.featured, "initial": term.initial,
        "names": term.names(), "period": period_info(term.period), "areas": [a.name for a in areas], "area_slugs": [a.slug for a in areas],
        "image": asset_image(term.cover_asset, term.cover_alt or term.term, term.cover_credit), "url": f"/glossario/{term.slug}",
    }


def filtered(params, letter=True):
    """Filtros comuns: q (sem acentos), area, periodo, destaque e letra."""
    qs = term_queryset()
    for word in fold(params.get("q", "").strip()[:100]).split():
        qs = qs.filter(search_text__contains=word)
    if params.get("area"):
        qs = qs.filter(pk__in=GlossaryTerm.objects.filter(areas__slug=params["area"]).values("pk"))
    if params.get("periodo"):
        qs = qs.filter(period__slug=params["periodo"])
    if params.get("destaque") in {"1", "true"}:
        qs = qs.filter(featured=True)
    if letter:
        value = str(params.get("letra", "")).strip().upper()
        if value in LETTERS or value == "#":
            qs = qs.filter(initial=value)
    return qs


class GlossaryList(generics.ListAPIView):
    """/api/glossary/?q=&letra=A&area=<slug>&periodo=<slug>&destaque=1&ordem=alfabetica|recentes&page=&page_size="""
    permission_classes = [permissions.AllowAny]
    pagination_class = PublicPagination

    def get_queryset(self):
        p = self.request.query_params
        order = ["-published_at", "sort_key"] if p.get("ordem") == "recentes" else ["sort_key"]
        return stable(filtered(p).order_by(*order))

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response([term_card(t) for t in page])


class GlossaryIndex(APIView):
    """/api/glossary/index/?q=&area=&periodo= — contagem real por letra (com os filtros, exceto a letra), áreas e períodos
    com termos publicados, total geral (Home) e o conceito em destaque com seus estudos relacionados (artigos publicados)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        p = request.query_params
        counts = dict(filtered(p, letter=False).order_by().values_list("initial").annotate(n=Count("id")))
        published = GlossaryTerm.objects.filter(status=PUBLISHED)
        live = Q(glossary_terms__status=PUBLISHED)
        areas = KnowledgeArea.objects.annotate(n=Count("glossary_terms", filter=live, distinct=True)).filter(n__gt=0).order_by("order", "name")
        periods = HistoricalPeriod.objects.annotate(n=Count("glossary_terms", filter=live, distinct=True)).filter(n__gt=0).order_by("order", "start_year", "name")
        featured = term_queryset().filter(featured=True).order_by("-published_at", "sort_key").first()
        data = {
            "total": published.count(),
            "letters": [{"letter": x, "count": counts.get(x, 0)} for x in LETTERS] + ([{"letter": "#", "count": counts["#"]}] if counts.get("#") else []),
            "areas": [{"name": a.name, "slug": a.slug, "count": a.n} for a in areas],
            "periods": [{**period_info(x), "count": x.n} for x in periods],
            "featured": None,
        }
        if featured:
            links = GlossaryArticle.objects.filter(term=featured, article__status="published").select_related("article", "article__theme", "article__cover_asset")[:3]
            data["featured"] = {**term_card(featured), "studies": [article_item(link) for link in links]}
        return Response(data)


def article_item(link):
    a = link.article
    return {"id": a.pk, "slug": a.slug, "title": a.title, "excerpt": a.excerpt, "note": link.note, "theme": a.theme.name, "cover_image": cover_info(a), "url": f"/artigos/{a.slug}"}


def detail_prefetches():
    linked = GlossaryTerm.objects.filter(status=PUBLISHED).select_related("period", "cover_asset").prefetch_related("areas")
    from .models import Event, Person
    return (
        Prefetch("relation_links", queryset=GlossaryRelation.objects.filter(related__status=PUBLISHED).prefetch_related(Prefetch("related", queryset=linked)), to_attr="published_relation_links"),
        Prefetch("related_from", queryset=GlossaryRelation.objects.filter(term__status=PUBLISHED).prefetch_related(Prefetch("term", queryset=linked)), to_attr="published_incoming_links"),
        Prefetch("article_links", queryset=GlossaryArticle.objects.filter(article__status="published").select_related("article", "article__theme", "article__cover_asset"), to_attr="published_article_links"),
        Prefetch("theme_links", queryset=GlossaryTheme.objects.select_related("theme", "theme__cover_asset")),
        Prefetch("person_links", queryset=GlossaryPerson.objects.filter(person__status=PUBLISHED).prefetch_related(Prefetch("person", queryset=Person.objects.select_related("period", "cover_asset").prefetch_related("areas"))), to_attr="published_person_links"),
        Prefetch("event_links", queryset=GlossaryEvent.objects.filter(event__status=PUBLISHED).prefetch_related(Prefetch("event", queryset=Event.objects.select_related("period", "cover_asset"))), to_attr="published_event_links"),
        Prefetch("book_links", queryset=GlossaryBook.objects.filter(book__active=True).select_related("book", "book__cover_asset"), to_attr="active_book_links"),
        Prefetch("reference_links", queryset=GlossaryReference.objects.select_related("reference")),
    )


def term_detail(term, with_relations=True):
    data = term_card(term)
    data.update({
        "alternative_names": [n.strip() for n in (term.alternative_names or "").splitlines() if n.strip()],
        "synonyms": [n.strip() for n in (term.synonyms or "").splitlines() if n.strip()],
        **{name: getattr(term, name) for name in GlossaryTerm.HTML_FIELDS},
        "image_kind": term.image_kind, "image_kind_label": term.get_image_kind_display(),
        "seo_title": term.seo_title, "seo_description": term.seo_description, "published_at": term.published_at, "updated_at": term.updated_at,
        "terms": [], "articles": [], "themes": [], "people": [], "events": [], "books": [], "references": {"cited": [], "primary": [], "further": []}, "documents": [],
    })
    if not with_relations or not term.pk:
        return data
    seen, related = set(), []
    for link in term.published_relation_links:  # relações registradas aqui e, em seguida, as registradas pelo outro termo
        if link.related_id not in seen:
            seen.add(link.related_id)
            related.append({**term_card(link.related), "note": link.note})
    for link in term.published_incoming_links:
        if link.term_id not in seen:
            seen.add(link.term_id)
            related.append({**term_card(link.term), "note": ""})
    data["terms"] = related
    from .documents import linked_documents
    data["documents"] = linked_documents(term_links__term=term)
    data["articles"] = [article_item(link) for link in term.published_article_links]
    data["themes"] = [{"id": link.theme.pk, "slug": link.theme.slug, "name": link.theme.name, "note": link.note, "cover_image": cover_info(link.theme)} for link in term.theme_links.all()]
    data["people"] = [{**person_card(link.person), "note": link.note} for link in term.published_person_links]
    data["events"] = [{**event_card(link.event), "note": link.note} for link in term.published_event_links]
    data["books"] = [{**BookPublicSerializer(link.book).data, "note": link.note} for link in term.active_book_links]
    for link in term.reference_links.all():
        data["references"][link.role].append({**format_reference(link.reference, link.locator), "note": link.note})
    return data


class GlossaryDetail(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        return Response(term_detail(get_object_or_404(term_queryset().prefetch_related(*detail_prefetches()), slug=slug)))
