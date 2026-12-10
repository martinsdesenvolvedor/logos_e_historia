"""API pública de Documentos históricos (Etapa E): somente documentos publicados; relações filtradas; sem N+1.

Direitos (regra autoritativa, aplicada aqui e na pré-visualização):
- Texto original, transcrição e tradução só saem na API com os direitos do respectivo aspecto verificados
  (situação compatível com o uso do portal + data de verificação + evidência/condições + crédito quando exigido).
- Imagem que reproduz o documento (original, reprodução digital, fac-símile) exige os direitos de imagem;
  representação artística e ilustração contextual são da biblioteca de mídia do portal (com crédito próprio).
- O arquivo PDF não tem URL direta: é entregue por /api/documents/<slug>/arquivo/ somente com o documento publicado,
  arquivo habilitado e direitos do arquivo verificados. Em qualquer outro caso: 404 (sem revelar a existência).
"""
from django.db.models import Count, Prefetch, Q
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .admin_api.sanitizer import plain_text
from .admin_api.serializers import cover_info
from .encyclopedia import PUBLISHED, asset_image, event_card, format_reference, period_info, person_card
from .historical import date_payload, fold, roman
from .models import (
    DocumentArticle, DocumentBook, DocumentEvent, DocumentGlossary, DocumentPerson, DocumentReference, DocumentReferenceRole,
    DocumentRelation, DocumentTheme, DocumentType, HistoricalDocument, HistoricalPeriod, KnowledgeArea, rights_clear,
)
from .pagination import PublicPagination, stable
from .serializers import BookPublicSerializer

AVAILABILITY = {"integral": "has_full_text", "externa": "has_external", "comentado": "has_commentary"}
AVAILABILITY_LABELS = {"integral": "Documento integral", "externa": "Consulta no acervo original", "comentado": "Documento comentado"}


def document_queryset():
    return HistoricalDocument.objects.filter(status=PUBLISHED).select_related("doc_type", "period", "cover_asset", "author_person").prefetch_related("areas")


def doc_range(doc):
    start, end = date_payload(doc, "start"), date_payload(doc, "end")
    labels = [d["label"] for d in (start, end) if d]
    if len(labels) == 2 and labels[0] == labels[1]:
        labels = labels[:1]
    return " – ".join(labels)


def author_label(doc):
    if doc.author_name:
        return doc.author_name
    if doc.author_person_id and doc.author_person.status == PUBLISHED:
        return doc.author_person.name
    return "Autoria desconhecida" if doc.authorship == HistoricalDocument.Authorship.UNKNOWN else ""


def document_image(doc):
    """Imagem só quando permitida; a natureza (documento, reprodução, ilustração…) acompanha sempre a imagem."""
    if not doc.public_image():
        return None
    image = asset_image(doc.cover_asset, doc.cover_alt or doc.title, doc.cover_credit)
    if image:
        image.update({"kind": doc.image_kind, "kind_label": doc.get_image_kind_display(), "source": doc.cover_source})
    return image


def availability(doc):
    return [key for key, field in AVAILABILITY.items() if getattr(doc, field)]


def document_card(doc):
    areas = list(doc.areas.all()) if doc.pk else []
    return {
        "id": doc.pk, "slug": doc.slug, "title": doc.title, "original_title": doc.original_title, "summary": doc.summary, "featured": doc.featured,
        "type": {"name": doc.doc_type.name, "slug": doc.doc_type.slug} if doc.doc_type_id else None,
        "author": author_label(doc), "authorship": doc.authorship, "authorship_label": doc.get_authorship_display() if doc.authorship else "",
        "language": doc.original_language, "start": date_payload(doc, "start"), "end": date_payload(doc, "end"), "range": doc_range(doc),
        "period": period_info(doc.period), "areas": [a.name for a in areas], "area_slugs": [a.slug for a in areas],
        "image": document_image(doc), "availability": availability(doc), "url": f"/documentos/{doc.slug}",
    }


def century_of(year):
    return (abs(year) - 1) // 100 + 1 if year else None


def century_label(value):
    return f"Século {roman(abs(value))}{' a.C.' if value < 0 else ''}"


def filtered(params):
    """q (sem acentos), tipo, periodo, area, seculo (negativo = a.C.), idioma, disponibilidade e destaque."""
    qs = document_queryset()
    for word in fold(params.get("q", "").strip()[:100]).split():
        qs = qs.filter(search_text__contains=word)
    if params.get("tipo"):
        qs = qs.filter(doc_type__slug=params["tipo"])
    if params.get("periodo"):
        qs = qs.filter(period__slug=params["periodo"])
    if params.get("area"):
        qs = qs.filter(pk__in=HistoricalDocument.objects.filter(areas__slug=params["area"]).values("pk"))
    century = str(params.get("seculo", "")).strip()
    if century.lstrip("-").isdigit() and int(century):
        n = int(century)
        low, high = (100 * (abs(n) - 1) + 1, 100 * abs(n))
        qs = qs.filter(start_year__gte=-high, start_year__lte=-low) if n < 0 else qs.filter(start_year__gte=low, start_year__lte=high)
    if params.get("idioma"):
        qs = qs.filter(language_key=fold(params["idioma"]).strip())
    if params.get("disponibilidade") in AVAILABILITY:
        qs = qs.filter(**{AVAILABILITY[params["disponibilidade"]]: True})
    if params.get("destaque") in {"1", "true"}:
        qs = qs.filter(featured=True)
    return qs


ORDERS = {"recentes": ["-published_at", "sort_key"], "alfabetica": ["sort_key"]}


def ordered(qs, order):
    """Mais recentes no portal (padrão), cronologia histórica (datas desconhecidas ao final) ou ordem alfabética."""
    from django.db.models import F
    if order == "cronologica":
        return qs.order_by(F("start_sort").asc(nulls_last=True), "sort_key")
    return qs.order_by(*ORDERS.get(order, ORDERS["recentes"]))


class DocumentList(generics.ListAPIView):
    """/api/documents/?q=&tipo=&periodo=&area=&seculo=&idioma=&disponibilidade=&ordem=recentes|cronologica|alfabetica&page=&page_size="""
    permission_classes = [permissions.AllowAny]
    pagination_class = PublicPagination

    def get_queryset(self):
        return stable(ordered(filtered(self.request.query_params), self.request.query_params.get("ordem")))

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response([document_card(d) for d in page])


class DocumentIndex(APIView):
    """/api/documents/index/ — total (Home), facetas com contagens reais dos publicados e o documento em destaque
    com as fontes complementares (documentos relacionados publicados)."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        published = HistoricalDocument.objects.filter(status=PUBLISHED)
        live = Q(documents__status=PUBLISHED)
        types = DocumentType.objects.annotate(n=Count("documents", filter=live, distinct=True)).filter(n__gt=0)
        periods = HistoricalPeriod.objects.annotate(n=Count("documents", filter=live, distinct=True)).filter(n__gt=0).order_by("order", "start_year", "name")
        areas = KnowledgeArea.objects.annotate(n=Count("documents", filter=live, distinct=True)).filter(n__gt=0).order_by("order", "name")
        centuries = {}
        for year in published.exclude(start_year=None).values_list("start_year", flat=True):
            key = century_of(year) * (-1 if year < 0 else 1)
            centuries[key] = centuries.get(key, 0) + 1
        languages = {}
        for key, name, n in published.exclude(language_key="").values_list("language_key", "original_language").annotate(n=Count("id")).order_by("-n"):
            entry = languages.setdefault(key, {"name": name, "slug": key, "count": 0})
            entry["count"] += n
        featured = document_queryset().filter(featured=True).order_by("-published_at", "sort_key").first()
        data = {
            "total": published.count(),
            "types": [{"name": t.name, "slug": t.slug, "count": t.n} for t in types],
            "periods": [{**period_info(p), "count": p.n} for p in periods],
            "areas": [{"name": a.name, "slug": a.slug, "count": a.n} for a in areas],
            "centuries": [{"value": c, "label": century_label(c), "count": n} for c, n in sorted(centuries.items())],
            "languages": sorted(languages.values(), key=lambda x: fold(x["name"])),
            "availability": [{"slug": k, "label": AVAILABILITY_LABELS[k], "count": published.filter(**{f: True}).count()} for k, f in AVAILABILITY.items()],
            "featured": None,
        }
        if featured:
            related = [link.related for link in DocumentRelation.objects.filter(document=featured, related__status=PUBLISHED).select_related(
                "related__doc_type", "related__period", "related__cover_asset", "related__author_person").prefetch_related("related__areas")[:3]]
            data["featured"] = {**document_card(featured), "related": [document_card(d) for d in related]}
        return Response(data)


def article_item(link):
    a = link.article
    return {"id": a.pk, "slug": a.slug, "title": a.title, "excerpt": a.excerpt, "note": link.note, "theme": a.theme.name, "cover_image": cover_info(a), "url": f"/artigos/{a.slug}"}


def term_item(term, note=""):
    return {"id": term.pk, "slug": term.slug, "term": term.term, "summary": term.summary, "note": note,
            "image": asset_image(term.cover_asset, term.cover_alt or term.term, term.cover_credit), "url": f"/glossario/{term.slug}"}


def reference_item(link):
    """Localizador com o tipo (fólio, cânon, parágrafo…); “página” mantém o formato da citação (p. 12)."""
    kind = link.locator_kind
    if link.locator and kind and kind != HistoricalDocument.Locator.PAGE:
        item = format_reference(link.reference)
        item["text"] = f"{item['text'].rstrip('.')}. {link.get_locator_kind_display()} {link.locator}."
    else:
        item = format_reference(link.reference, link.locator)
    return {**item, "note": link.note, "role": link.role}


def detail_prefetches():
    linked = HistoricalDocument.objects.filter(status=PUBLISHED).select_related("doc_type", "period", "cover_asset", "author_person").prefetch_related("areas")
    return (
        Prefetch("relation_links", queryset=DocumentRelation.objects.filter(related__status=PUBLISHED).prefetch_related(Prefetch("related", queryset=linked)), to_attr="published_relation_links"),
        Prefetch("related_from", queryset=DocumentRelation.objects.filter(document__status=PUBLISHED).prefetch_related(Prefetch("document", queryset=linked)), to_attr="published_incoming_links"),
        Prefetch("article_links", queryset=DocumentArticle.objects.filter(article__status="published").select_related("article", "article__theme", "article__cover_asset"), to_attr="published_article_links"),
        Prefetch("theme_links", queryset=DocumentTheme.objects.select_related("theme", "theme__cover_asset")),
        Prefetch("person_links", queryset=DocumentPerson.objects.filter(person__status=PUBLISHED).select_related("person", "person__period", "person__cover_asset").prefetch_related("person__areas"), to_attr="published_person_links"),
        Prefetch("event_links", queryset=DocumentEvent.objects.filter(event__status=PUBLISHED).select_related("event", "event__period", "event__cover_asset"), to_attr="published_event_links"),
        Prefetch("term_links", queryset=DocumentGlossary.objects.filter(term__status=PUBLISHED).select_related("term", "term__cover_asset"), to_attr="published_term_links"),
        Prefetch("book_links", queryset=DocumentBook.objects.filter(book__active=True).select_related("book", "book__cover_asset"), to_attr="active_book_links"),
        Prefetch("reference_links", queryset=DocumentReference.objects.select_related("reference")),
    )


def text_block(doc, field, prefix, extra):
    """Texto com identificação própria; None quando vazio ou sem direitos verificados."""
    if not getattr(doc, f"public_{field}")():
        return None
    block = {"html": getattr(doc, field), "license": getattr(doc, f"{prefix}_license") or getattr(doc, f"get_{prefix}_rights_display")(),
             "license_url": getattr(doc, f"{prefix}_license_url"), "credit": getattr(doc, f"{prefix}_credit")}
    block.update(extra)
    return block


def rights_summary(doc):
    """Resumo público dos direitos, por aspecto presente (a evidência interna não é publicada)."""
    present = {
        "original": bool(plain_text(doc.original_text)) or bool(doc.source_url),
        "image": bool(doc.cover_asset_id) and doc.image_is_reproduction(),
        "transcription": bool(plain_text(doc.transcription)),
        "translation": bool(plain_text(doc.translation)),
        "file": bool(doc.file) and doc.file_enabled,
    }
    out = []
    for prefix, label in HistoricalDocument.RIGHTS_ASPECTS:
        if not present[prefix]:
            continue
        clear = rights_clear(doc, prefix)
        out.append({"aspect": prefix, "label": label, "status": getattr(doc, f"{prefix}_rights"),
                    "status_label": getattr(doc, f"get_{prefix}_rights_display")() if clear else "Reprodução não disponibilizada no portal",
                    "license": getattr(doc, f"{prefix}_license") if clear else "", "license_url": getattr(doc, f"{prefix}_license_url") if clear else "",
                    "credit": getattr(doc, f"{prefix}_credit") if clear else "", "public": clear})
    return out


def reference_or_none(ref):
    return format_reference(ref) if ref else None


def document_detail(doc, with_relations=True):
    data = document_card(doc)
    withheld = [name for name in ("original_text", "transcription", "translation") if plain_text(getattr(doc, name)) and not getattr(doc, f"public_{'original' if name == 'original_text' else name}")()]
    data.update({
        "alternative_titles": doc.titles(), "place_of_origin": doc.place_of_origin,
        "author_person": person_card(doc.author_person) if doc.author_person_id and doc.author_person.status == PUBLISHED else None,
        "origin_event": event_card(doc.origin_event) if doc.origin_event_id and doc.origin_event.status == PUBLISHED else None,
        **{name: getattr(doc, name) for name in HistoricalDocument.EDITORIAL_FIELDS},
        "citation_unit": doc.get_citation_unit_display() if doc.citation_unit else "",
        "numbering": doc.get_numbering_display() if doc.numbering else "",
        "provenance": {
            "repository": doc.repository, "repository_kind": doc.get_repository_kind_display() if doc.repository_kind else "",
            "collection": doc.collection, "shelfmark": doc.shelfmark, "source_url": doc.source_url, "rights_page_url": doc.rights_page_url,
            "accessed_on": doc.accessed_on, "consulted_edition": doc.consulted_edition, "required_credit": doc.required_credit, "notes": doc.provenance_notes,
        },
        "rights": rights_summary(doc),
        "original_text": text_block(doc, "original", "original", {"language": doc.original_language}),
        "transcription": text_block(doc, "transcription", "transcription", {
            "author": doc.transcription_author, "edition": doc.transcription_edition, "institution": doc.transcription_institution,
            "reference": reference_or_none(doc.transcription_reference), "version": doc.transcription_version}),
        "translation": text_block(doc, "translation", "translation", {
            "kind": doc.translation_kind, "kind_label": doc.get_translation_kind_display() if doc.translation_kind else "",
            "author": doc.translation_author, "edition": doc.translation_edition, "institution": doc.translation_institution,
            "reference": reference_or_none(doc.translation_reference), "version": doc.translation_version, "notes": doc.translation_notes}),
        "withheld": withheld,
        "file": {"url": f"/api/documents/{doc.slug}/arquivo/", "download_url": f"/api/documents/{doc.slug}/arquivo/?download=1", "name": doc.file_name, "size": doc.file_size} if doc.public_file() else None,
        "seo_title": doc.seo_title, "seo_description": doc.seo_description, "published_at": doc.published_at, "updated_at": doc.updated_at,
        "documents": [], "people": [], "events": [], "terms": [], "articles": [], "themes": [], "books": [],
        "references": {role: [] for role, _ in DocumentReferenceRole.choices},
    })
    if not with_relations or not doc.pk:
        return data
    seen, related = set(), []
    for link in doc.published_relation_links:
        if link.related_id not in seen:
            seen.add(link.related_id)
            related.append({**document_card(link.related), "note": link.note})
    for link in doc.published_incoming_links:
        if link.document_id not in seen:
            seen.add(link.document_id)
            related.append({**document_card(link.document), "note": ""})
    data["documents"] = related
    data["people"] = [{**person_card(link.person), "note": link.note} for link in doc.published_person_links]
    data["events"] = [{**event_card(link.event), "note": link.note} for link in doc.published_event_links]
    data["terms"] = [term_item(link.term, link.note) for link in doc.published_term_links]
    data["articles"] = [article_item(link) for link in doc.published_article_links]
    data["themes"] = [{"id": link.theme.pk, "slug": link.theme.slug, "name": link.theme.name, "note": link.note, "cover_image": cover_info(link.theme)} for link in doc.theme_links.all()]
    data["books"] = [{**BookPublicSerializer(link.book).data, "note": link.note} for link in doc.active_book_links]
    for link in doc.reference_links.all():
        data["references"][link.role].append(reference_item(link))
    return data


class DocumentDetail(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        return Response(document_detail(get_object_or_404(document_queryset().prefetch_related(*detail_prefetches()), slug=slug)))


def pdf_response(doc, download):
    response = FileResponse(doc.file.open("rb"), content_type="application/pdf", as_attachment=download, filename=doc.file_name or f"{doc.slug}.pdf")
    response["X-Content-Type-Options"] = "nosniff"
    response["Cache-Control"] = "no-cache"
    response["Content-Security-Policy"] = "default-src 'none'; object-src 'self'; frame-ancestors 'none'"
    return response


class DocumentFile(APIView):
    """/api/documents/<slug>/arquivo/[?download=1] — PDF somente quando publicado, habilitado e com direitos verificados."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        doc = HistoricalDocument.objects.filter(status=PUBLISHED, slug=slug).first()
        if not doc or not doc.public_file():
            raise Http404
        try:
            return pdf_response(doc, request.query_params.get("download") == "1")
        except (FileNotFoundError, OSError):
            raise Http404


def linked_documents(**filters):
    """Documentos publicados ligados a um personagem, evento ou termo (relações recíprocas nos outros módulos)."""
    q = Q()
    for key, value in filters.items():
        q |= Q(**{key: value})
    docs = document_queryset().filter(q).distinct().order_by("start_sort", "sort_key")[:12]
    return [document_card(d) for d in docs]
