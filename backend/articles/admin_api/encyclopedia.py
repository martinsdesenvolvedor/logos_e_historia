"""Painel · Enciclopédia: base editorial genérica (reutilizada pelos próximos módulos) + Personagens históricos.

Regras autoritativas (backend):
- Criar e editar rascunhos: add/change do modelo. Registro publicado só é alterado por quem tem publish_<modelo>,
  com confirmação explícita (cabeçalho X-Confirm-Public-Update), e nunca por salvamento automático.
- Publicar e despublicar: publish_<modelo>. Excluir: delete_<modelo> (somente administrador), só despublicado e
  sem outros registros apontando para ele.
- Relações: PUT substitui a lista inteira, na ordem enviada; sem duplicidade; sem autorrelação; só registros existentes.
"""
from datetime import timedelta

from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import models, transaction
from django.db.models import Q
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from ..citations import articles_citing
from ..encyclopedia import asset_image, event_detail, event_detail_prefetches, format_reference, person_detail
from ..historical import clean_dates, date_payload, date_values, fold, interval_error, sort_key
from ..models import (
    EVENT_RELATION_INVERSE, AcademicReference, Article, Book, ContentRevision, EditorialStatus, Event, EventArticle, EventBook, EventPerson,
    EventReference, EventRelation, EventRelationKind, EventTheme, HistoricalPeriod, KnowledgeArea, MediaAsset, Person, PersonArticle,
    PersonBook, PersonReference, PersonRelation, PersonTheme, Theme, TimelineEntry,
    GlossaryArticle, GlossaryBook, GlossaryEvent, GlossaryPerson, GlossaryReference, GlossaryRelation, GlossaryTerm, GlossaryTheme,
    DocumentArticle, DocumentBook, DocumentEvent, DocumentGlossary, DocumentPerson, DocumentReference, DocumentRelation, DocumentTheme,
    DocumentType, HistoricalDocument, rights_clear, rights_problems,
)
from ..pagination import StableOrderingFilter
from ..reference_matching import KEY_FIELDS, find_matches, lock_creation, normalized_key
from ..search_signals import refresh_owner
from . import audit
from .sanitizer import plain_text
from .serializers import book_cover, cover_info, labels_of, unique_slug
from .views import AdminMixin, AdminOptionalPagination, conflict, is_background

PUBLISHED = EditorialStatus.PUBLISHED
CONFIRM = "HTTP_X_CONFIRM_PUBLIC_UPDATE"


# ---------------------------------------------------------------- tabelas de apoio (somente administrador)
class PeriodAdminSerializer(serializers.ModelSerializer):
    image = serializers.SerializerMethodField()
    people_count = serializers.SerializerMethodField()
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=140)

    class Meta:
        model = HistoricalPeriod
        fields = ("id", "name", "slug", "eyebrow", "description", "start_year", "end_year", "cover_asset", "image", "order", "people_count")

    def get_image(self, obj):
        return asset_image(obj.cover_asset, obj.name)

    def get_people_count(self, obj):
        return obj.people.count()

    def validate(self, attrs):
        for key in ("start_year", "end_year"):
            if attrs.get(key) == 0:
                raise serializers.ValidationError({key: "Não existe ano zero na convenção a.C./d.C."})
        start, end = attrs.get("start_year", getattr(self.instance, "start_year", None)), attrs.get("end_year", getattr(self.instance, "end_year", None))
        if start is not None and end is not None and end < start:
            raise serializers.ValidationError({"end_year": "O ano final não pode ser anterior ao inicial."})
        if not attrs.get("slug") and (attrs.get("name") or not self.instance):
            attrs["slug"] = unique_slug(HistoricalPeriod, attrs.get("name") or self.instance.name, getattr(self.instance, "pk", None), 140)
        return attrs


class AreaAdminSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=140)
    people_count = serializers.SerializerMethodField()

    class Meta:
        model = KnowledgeArea
        fields = ("id", "name", "slug", "order", "people_count")

    def get_people_count(self, obj):
        return obj.people.count()

    def validate(self, attrs):
        if not attrs.get("slug") and (attrs.get("name") or not self.instance):
            attrs["slug"] = unique_slug(KnowledgeArea, attrs.get("name") or self.instance.name, getattr(self.instance, "pk", None), 140)
        return attrs


class ReferenceAdminSerializer(serializers.ModelSerializer):
    citation = serializers.SerializerMethodField()
    usage = serializers.SerializerMethodField()

    class Meta:
        model = AcademicReference
        fields = ("id", "kind", "authors", "title", "container_title", "edition", "publisher", "place", "year", "volume", "pages", "doi", "url",
                  "accessed_on", "is_primary_source", "notes", "citation", "usage", "updated_at")
        read_only_fields = ("updated_at",)

    def get_citation(self, obj):
        return format_reference(obj)["text"]

    def get_usage(self, obj):
        return (obj.person_links.count() + obj.event_links.count() + obj.glossary_links.count() + obj.document_links.count()
                + obj.transcribed_documents.count() + obj.translated_documents.count() + articles_citing(obj.pk).count())

    def validate(self, attrs):
        if attrs.get("accessed_on") and not (attrs.get("url") or getattr(self.instance, "url", "")):
            raise serializers.ValidationError({"accessed_on": "A data de acesso se aplica a fontes com endereço eletrônico."})
        return attrs


class SimpleAdminViewSet(AdminMixin, viewsets.ModelViewSet):
    """CRUD com auditoria; exclusão bloqueada quando o registro está em uso (PROTECT)."""
    filter_backends = [StableOrderingFilter]
    search_attr = "name"

    def get_queryset(self):
        qs = self.queryset.all()
        term = fold(self.request.query_params.get("search", "").strip()[:100])
        if term:
            ids = [pk for pk, text in qs.values_list("pk", self.search_attr) if term in fold(text)] if self.search_attr != "search_text" else None
            qs = qs.filter(pk__in=ids) if ids is not None else qs.filter(search_text__contains=term)
        return qs

    def perform_create(self, serializer):
        audit.log_added(self.request, serializer.save())

    def perform_update(self, serializer):
        audit.log_changed(self.request, serializer.save())

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        try:
            with transaction.atomic():
                audit.log_deleted(request, obj)
                obj.delete()
        except ProtectedError:
            return conflict("protected", "Este registro está em uso por outros conteúdos e não pode ser excluído. Remova as associações antes.")
        return Response(status=status.HTTP_204_NO_CONTENT)


class PeriodViewSet(SimpleAdminViewSet):
    perm_model = ("articles", "historicalperiod")
    queryset = HistoricalPeriod.objects.select_related("cover_asset")
    serializer_class = PeriodAdminSerializer
    ordering = ["order", "start_year", "name"]
    ordering_fields = ["order", "name", "start_year"]


class AreaViewSet(SimpleAdminViewSet):
    perm_model = ("articles", "knowledgearea")
    queryset = KnowledgeArea.objects.all()
    serializer_class = AreaAdminSerializer
    ordering = ["order", "name"]
    ordering_fields = ["order", "name"]


class ReferenceViewSet(SimpleAdminViewSet):
    perm_model = ("articles", "academicreference")
    queryset = AcademicReference.objects.all()
    serializer_class = ReferenceAdminSerializer
    search_attr = "search_text"
    ordering = ["authors", "title"]
    ordering_fields = ["authors", "title", "updated_at"]

    def _summary(self, ref):
        return {"id": ref.pk, "title": ref.title, "authors": ref.authors, "year": ref.year, "edition": ref.edition, "publisher": ref.publisher,
                "citation": format_reference(ref)["text"]}

    def _duplicate_response(self, request, exclude_pk=None):
        """409 quando já existe cadastro idêntico (sempre) ou semelhante (a menos que se confirme que é outra edição/tradução/volume)."""
        exact, similar = find_matches(request.data, exclude_pk)
        if exact:
            return conflict("duplicate_reference", "Já existe uma referência com estes mesmos dados. Reutilize a fonte cadastrada em vez de criar outra.",
                            existing=[self._summary(r) for r in exact[:5]])
        confirmed = str(request.data.get("confirm_distinct", "")).lower() in ("true", "1")
        if similar and not exclude_pk and not confirmed:
            return conflict("similar_reference", "Há fontes semelhantes (mesma autoria e título). Se for outra edição, tradução ou volume, confirme o cadastro.",
                            similar=[self._summary(r) for r in similar[:5]])
        return None

    def create(self, request, *args, **kwargs):
        with transaction.atomic():
            lock_creation()
            blocked = self._duplicate_response(request)
            return blocked if blocked is not None else super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        with transaction.atomic():
            lock_creation()
            instance = self.get_object()
            merged = {name: request.data.get(name, getattr(instance, name)) for name in KEY_FIELDS}
            # só confere quando os dados de identificação mudam: um registro já duplicado continua editável (notas, tipo etc.)
            changed = normalized_key(merged) != normalized_key(instance)
            blocked = self._duplicate_response(type("Payload", (), {"data": merged})(), instance.pk) if changed else None
            return blocked if blocked is not None else super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        # a citação no texto de um artigo não é uma chave estrangeira: a proteção é verificada aqui
        total = articles_citing(self.get_object().pk).count()
        if total:
            return conflict("protected", f"Esta referência é citada em {total} artigo(s). Remova as citações antes de excluí-la.")
        return super().destroy(request, *args, **kwargs)


# ---------------------------------------------------------------- base editorial genérica
class DateFieldsMixin(serializers.Serializer):
    """Validação das datas históricas com as mesmas regras do modelo (mensagens por campo)."""
    date_prefixes = ()

    def validate_dates(self, attrs):
        probe = type("Probe", (), {})()
        for prefix, _ in self.date_prefixes:
            for key in ("year", "month", "day", "precision", "approx", "label"):
                name = f"{prefix}_{key}"
                default = False if key == "approx" else ("" if key in ("precision", "label") else None)
                setattr(probe, name, attrs[name] if name in attrs else getattr(self.instance, name, default))
        try:
            clean_dates(probe, self.date_prefixes)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict)
        return probe


class PersonAdminSerializer(DateFieldsMixin, serializers.ModelSerializer):
    date_prefixes = Person.DATE_FIELDS
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=180)
    expected_updated_at = serializers.DateTimeField(write_only=True, required=False)
    cover = serializers.SerializerMethodField()
    period_detail = serializers.SerializerMethodField()
    areas = serializers.PrimaryKeyRelatedField(many=True, queryset=KnowledgeArea.objects.all(), required=False)
    public_url = serializers.SerializerMethodField()
    dates = serializers.SerializerMethodField()

    class Meta:
        model = Person
        fields = (
            "id", "name", "alternative_names", "slug", "cover_asset", "cover", "cover_alt", "cover_credit", "image_kind", "summary",
            "biography", "historical_context", "thought", "contributions", "works", "legacy", "birth_place", "death_place", "geographic_context",
            "period", "period_detail", "areas", "featured", "seo_title", "seo_description", "status", "published_at", "created_at", "updated_at",
            "public_url", "dates", "expected_updated_at",
            *[f"{p}_{k}" for p, _ in Person.DATE_FIELDS for k in ("year", "month", "day", "precision", "approx", "label")],
        )
        read_only_fields = ("status", "published_at", "created_at", "updated_at")

    def get_cover(self, obj):
        return asset_image(obj.cover_asset, obj.cover_alt or obj.name, obj.cover_credit)

    def get_period_detail(self, obj):
        return {"id": obj.period.pk, "name": obj.period.name} if obj.period_id else None

    def get_public_url(self, obj):
        return f"/personagens/{obj.slug}" if obj.status == PUBLISHED else None

    def get_dates(self, obj):
        return {"birth": date_payload(obj, "birth"), "death": date_payload(obj, "death")}

    def validate(self, attrs):
        probe = self.validate_dates(attrs)
        birth, death = sort_key(date_values(probe, "birth")), sort_key(date_values(probe, "death"))
        if birth is not None and death is not None and death < birth:
            raise serializers.ValidationError({"death_year": "O falecimento não pode ser anterior ao nascimento."})
        name = attrs.get("name", getattr(self.instance, "name", ""))
        if not str(name).strip():
            raise serializers.ValidationError({"name": "Informe o nome principal."})
        if "slug" in attrs and not attrs["slug"] or not self.instance and not attrs.get("slug"):
            attrs["slug"] = unique_slug(Person, name, getattr(self.instance, "pk", None), 180)
        elif attrs.get("slug") and Person.objects.filter(slug=attrs["slug"]).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"slug": "Já existe um personagem com este endereço."})
        return attrs


def lookup_item(obj):
    """Formato único dos resultados de pesquisa e das relações: identificação, miniatura e situação."""
    if isinstance(obj, Person):
        dates = " – ".join(filter(None, [(date_payload(obj, "birth") or {}).get("label"), (date_payload(obj, "death") or {}).get("label")]))
        return {"id": obj.pk, "title": obj.name, "subtitle": " · ".join(filter(None, [obj.period.name if obj.period_id else "", dates])), "image": (asset_image(obj.cover_asset) or {}).get("url"), "status": obj.status, "public": obj.status == PUBLISHED}
    if isinstance(obj, Event):
        dates = " – ".join(filter(None, [(date_payload(obj, "start") or {}).get("label"), (date_payload(obj, "end") or {}).get("label")]))
        return {"id": obj.pk, "title": obj.title, "subtitle": " · ".join(filter(None, [obj.get_kind_display(), dates])), "image": (asset_image(obj.cover_asset) or {}).get("url"), "status": obj.status, "public": obj.status == PUBLISHED}
    if isinstance(obj, GlossaryTerm):
        return {"id": obj.pk, "title": obj.term, "subtitle": " · ".join(filter(None, [obj.summary[:90]])), "image": (asset_image(obj.cover_asset) or {}).get("url"), "status": obj.status, "public": obj.status == PUBLISHED}
    if isinstance(obj, HistoricalDocument):
        dates = " – ".join(filter(None, [(date_payload(obj, "start") or {}).get("label"), (date_payload(obj, "end") or {}).get("label")]))
        return {"id": obj.pk, "title": obj.title, "subtitle": " · ".join(filter(None, [obj.doc_type.name if obj.doc_type_id else "", obj.author_name, dates])), "image": (asset_image(obj.cover_asset) or {}).get("url"), "status": obj.status, "public": obj.status == PUBLISHED}
    if isinstance(obj, Article):
        return {"id": obj.pk, "title": obj.title, "subtitle": obj.theme.name if obj.theme_id else "", "image": (cover_info(obj) or {}).get("url"), "status": obj.status, "public": obj.status == "published"}
    if isinstance(obj, Theme):
        return {"id": obj.pk, "title": obj.name, "subtitle": obj.category.name if obj.category_id else "", "image": (cover_info(obj) or {}).get("url"), "status": "published", "public": True}
    if isinstance(obj, Book):
        return {"id": obj.pk, "title": obj.title, "subtitle": obj.author, "image": (book_cover(obj) or {}).get("url"), "status": "published" if obj.active else "draft", "public": obj.active}
    if isinstance(obj, AcademicReference):
        return {"id": obj.pk, "title": obj.title, "subtitle": " · ".join(filter(None, [obj.authors, obj.year, obj.get_kind_display()])), "image": None, "status": "published", "public": True, "primary": obj.is_primary_source}
    raise TypeError(obj)


LOOKUPS = {
    "articles": lambda: Article.objects.select_related("theme", "cover_asset").order_by("-updated_at"),
    "themes": lambda: Theme.objects.select_related("category", "cover_asset").order_by("name"),
    "people": lambda: Person.objects.select_related("period", "cover_asset").order_by("name"),
    "books": lambda: Book.objects.select_related("cover_asset").order_by("title"),
    "references": lambda: AcademicReference.objects.order_by("authors", "title"),
    "events": lambda: Event.objects.select_related("cover_asset").order_by("title"),
    "glossary": lambda: GlossaryTerm.objects.select_related("cover_asset").order_by("sort_key"),
    "documents": lambda: HistoricalDocument.objects.select_related("cover_asset", "doc_type").order_by("sort_key"),
}
LOOKUP_TEXT = {
    "articles": lambda o: f"{o.title} {o.subtitle} {o.theme.name}", "themes": lambda o: o.name, "books": lambda o: f"{o.title} {o.author}",
}
RELATION_EDITORS = ("articles.change_article", "articles.add_article", "articles.change_person", "articles.add_person", "articles.change_event", "articles.add_event", "articles.add_timelineentry", "articles.change_glossaryterm", "articles.add_glossaryterm", "articles.change_historicaldocument", "articles.add_historicaldocument")


class LookupView(AdminMixin, APIView):
    """/admin/lookup/<tipo>/?q= — pesquisa sem acentos para o “+ Adicionar” das relações (até 20 resultados)."""

    def get(self, request, kind):
        if kind not in LOOKUPS:
            return Response({"detail": "Tipo inexistente."}, status=status.HTTP_404_NOT_FOUND)
        if not any(request.user.has_perm(p) for p in RELATION_EDITORS):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        term = fold(request.query_params.get("q", "").strip()[:100])
        qs = LOOKUPS[kind]()
        if kind in ("people", "references", "events", "glossary", "documents"):
            for word in term.split():
                qs = qs.filter(search_text__contains=word)
            rows = list(qs[:20])
        else:
            rows = [o for o in qs[:2000] if all(w in fold(LOOKUP_TEXT[kind](o)) for w in term.split())][:20]
        items = [lookup_item(o) for o in rows]
        if request.query_params.get("timeline") and kind in ("people", "events"):
            # “+ Adicionar” da Linha do tempo: quais marcos cada registro admite (data conhecida) e quais já existem
            field = "person_id" if kind == "people" else "event_id"
            existing = {}
            for target, entry_kind in TimelineEntry.objects.filter(**{f"{field}__in": [o.pk for o in rows]}).values_list(field, "kind"):
                existing.setdefault(target, []).append(entry_kind)
            for obj, item in zip(rows, items):
                if kind == "people":
                    known = {"birth": obj.birth_sort is not None, "death": obj.death_sort is not None}
                    known["life"] = known["birth"] or known["death"]
                else:
                    known = {"event": obj.start_sort is not None or obj.end_sort is not None}
                item["timeline"] = {"available": known, "existing": existing.get(obj.pk, [])}
        return Response(items)


class Relation:
    """Descrição de um tipo de relação: tabela de ligação, campo do alvo e campos extras permitidos."""
    def __init__(self, model, target, target_model, label, extra=(), key=("target",)):
        self.model, self.target, self.target_model, self.label, self.extra, self.key = model, target, target_model, label, extra, key


class EditorialViewSet(AdminMixin, viewsets.ModelViewSet):
    """Ciclo editorial completo para módulos da Enciclopédia (listagem, autosave, conflito, publicação, versões, relações)."""
    filter_backends = [StableOrderingFilter]
    ordering = ["-updated_at"]
    title_attr = "name"
    owner_attr = "person"
    relation_types = {}
    text_fields = ()
    noun = "registro"

    @property
    def model(self):
        return self.queryset.model

    def perm(self, action_name):
        return f"articles.{action_name}_{self.model._meta.model_name}"

    @property
    def action_perms(self):
        view = self.perm("view")
        return {"publish": [self.perm("publish")], "unpublish": [self.perm("publish")], "revisions": [view], "restore_revision": [self.perm("change")],
                "relations": [view], "preview": [view]}

    def get_queryset(self):
        qs = self.queryset.all()
        p = self.request.query_params
        if p.get("status") in {"draft", "review", "published"}:
            qs = qs.filter(status=p["status"])
        if p.get("featured") in {"1", "true"}:
            qs = qs.filter(featured=True)
        term = fold(p.get("search", "").strip()[:100])
        for word in term.split():
            qs = qs.filter(search_text__contains=word)
        return qs

    # ---- versões
    def snapshot(self, obj, kind):
        ct = ContentType.objects.get_for_model(obj)
        rows = ContentRevision.objects.filter(content_type=ct, object_id=obj.pk)
        last = rows.first()
        if kind == ContentRevision.Kind.AUTOSAVE and last and timezone.now() - last.created_at < timedelta(minutes=15):
            return
        ContentRevision.objects.create(content_type=ct, object_id=obj.pk, title=getattr(obj, self.title_attr)[:240], kind=kind, created_by=self.request.user,
                                       data={name: getattr(obj, name) for name in self.text_fields})
        stale = list(rows.values_list("id", flat=True)[30:])
        if stale:
            ContentRevision.objects.filter(id__in=stale).delete()

    # ---- CRUD
    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ser.validated_data.pop("expected_updated_at", None)
        obj = ser.save(status=EditorialStatus.DRAFT)
        audit.log_added(request, obj, f"Criado como rascunho ({self.noun}).")
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        published = instance.status == PUBLISHED
        if published and not request.user.has_perm(self.perm("publish")):
            return Response({"detail": f"Este {self.noun} está publicado. Somente quem publica pode alterá-lo."}, status=status.HTTP_403_FORBIDDEN)
        ser = self.get_serializer(instance, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        expected = data.pop("expected_updated_at", None)
        if expected and expected != instance.updated_at:
            return conflict("edit_conflict", "Este registro foi alterado por outra pessoa ou em outra janela. Recarregue para ver a versão mais recente.", current_updated_at=instance.updated_at)
        changed = {k: v for k, v in data.items() if (set(getattr(instance, k).all()) != set(v) if k == "areas" else getattr(instance, k, None) != v)}
        background = is_background(request)
        if published and changed:
            if background:
                return conflict("autosave_not_allowed", "Registros publicados não são salvos automaticamente.")
            if request.META.get(CONFIRM) != "true":
                return conflict("confirmation_required", f"Este {self.noun} está publicado. Confirme para atualizar o conteúdo público.")
        if not changed:
            return Response(self.get_serializer(instance).data)
        if any(k in changed for k in self.text_fields):
            self.snapshot(instance, ContentRevision.Kind.AUTOSAVE if background else ContentRevision.Kind.MANUAL)
        message = audit.changed_fields_message(instance, changed, labels_of(self.model, [k for k in changed if k != "areas"]))
        obj = ser.save()
        if not background:
            audit.log_changed(request, obj, message)
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        if obj.status == PUBLISHED:
            return conflict("unpublish_first", f"Despublique o {self.noun} antes de excluí-lo.")
        in_use = self.incoming_count(obj)
        if in_use:
            return conflict("in_use", f"Outros conteúdos apontam para este {self.noun} ({in_use}). Remova essas associações antes de excluir.", count=in_use)
        try:
            with transaction.atomic():
                audit.log_deleted(request, obj, f"Excluído ({self.noun}).")
                obj.delete()
        except ProtectedError:
            return conflict("protected", "Este registro está em uso e não pode ser excluído.")
        return Response(status=status.HTTP_204_NO_CONTENT)

    def incoming_count(self, obj):
        return 0

    def check_relations(self, obj, kind, rows):
        """Validação adicional de uma lista de relações (rows: [(alvo, valores)]). Devolve a mensagem de erro ou None."""
        return None

    def missing_for_publish(self, obj):
        return []

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        obj = self.get_object()
        missing = self.missing_for_publish(obj)
        if missing:
            return Response({"detail": "Para publicar, preencha: " + ", ".join(missing) + ".", "code": "incomplete", "fields": missing}, status=status.HTTP_400_BAD_REQUEST)
        if obj.status != PUBLISHED:
            self.snapshot(obj, ContentRevision.Kind.PUBLISH)
            obj.status = PUBLISHED
            obj.save()
            audit.log_changed(request, obj, "Publicado.")
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)

    @action(detail=True, methods=["post"])
    def unpublish(self, request, pk=None):
        obj = self.get_object()
        if obj.status == PUBLISHED:
            obj.status = EditorialStatus.DRAFT
            obj.save()
            audit.log_changed(request, obj, "Despublicado (voltou para rascunho).")
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)

    @action(detail=True, methods=["get"])
    def revisions(self, request, pk=None):
        obj = self.get_object()
        rows = ContentRevision.objects.filter(content_type=ContentType.objects.get_for_model(obj), object_id=obj.pk).select_related("created_by")[:30]
        return Response([{"id": r.id, "title": r.title, "kind": r.kind, "created_at": r.created_at, "created_by_name": (r.created_by.first_name or r.created_by.username) if r.created_by else ""} for r in rows])

    @action(detail=True, methods=["post"], url_path=r"revisions/(?P<rev_id>\d+)/restore")
    def restore_revision(self, request, pk=None, rev_id=None):
        obj = self.get_object()
        revision = ContentRevision.objects.filter(content_type=ContentType.objects.get_for_model(obj), object_id=obj.pk, pk=rev_id).first()
        if not revision:
            return Response({"detail": "Versão inexistente."}, status=status.HTTP_404_NOT_FOUND)
        if obj.status == PUBLISHED:
            if not request.user.has_perm(self.perm("publish")):
                return Response({"detail": f"Este {self.noun} está publicado. Somente quem publica pode alterá-lo."}, status=status.HTTP_403_FORBIDDEN)
            if request.META.get(CONFIRM) != "true":
                return conflict("confirmation_required", f"Este {self.noun} está publicado. Confirme para restaurar a versão no conteúdo público.")
        self.snapshot(obj, ContentRevision.Kind.RESTORE)
        for name, value in revision.data.items():
            if name in self.text_fields:
                setattr(obj, name, value)
        obj.save()
        audit.log_changed(request, obj, "Restaurou uma versão anterior do conteúdo.")
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)

    # ---- relações (“+ Adicionar”)
    def relation_rows(self, obj, rel):
        links = rel.model.objects.filter(**{self.owner_attr: obj}).select_related(rel.target)
        out = []
        for link in links:
            target = getattr(link, rel.target)
            item = {"target": lookup_item(target), "note": link.note, "order": link.order}
            for extra in rel.extra:
                item[extra] = getattr(link, extra)
            out.append(item)
        return out

    @action(detail=True, methods=["get", "put"], url_path=r"relations/(?P<kind>[a-z]+)")
    def relations(self, request, pk=None, kind=None):
        obj = self.get_object()
        rel = self.relation_types.get(kind)
        if not rel:
            return Response({"detail": "Relação inexistente."}, status=status.HTTP_404_NOT_FOUND)
        if request.method == "GET":
            return Response(self.relation_rows(obj, rel))
        if not request.user.has_perm(self.perm("change")):
            return Response({"detail": "Você não tem permissão para alterar este registro."}, status=status.HTTP_403_FORBIDDEN)
        if obj.status == PUBLISHED and not request.user.has_perm(self.perm("publish")):
            return Response({"detail": f"Este {self.noun} está publicado. Somente quem publica pode alterá-lo."}, status=status.HTTP_403_FORBIDDEN)
        items = request.data.get("items") if isinstance(request.data, dict) else request.data
        if not isinstance(items, list):
            return Response({"items": ["Envie a lista de itens."]}, status=status.HTTP_400_BAD_REQUEST)
        ids = [item.get("target") for item in items if isinstance(item, dict)]
        if any(not isinstance(i, int) for i in ids):
            return Response({"items": ["Cada item precisa do identificador do registro."]}, status=status.HTTP_400_BAD_REQUEST)
        found = rel.target_model.objects.in_bulk(ids)
        if len(found) != len(set(ids)):
            return Response({"items": ["Um ou mais registros não existem mais. Recarregue a lista."]}, status=status.HTTP_400_BAD_REQUEST)
        if rel.target_model is self.model and obj.pk in ids:
            return Response({"items": [f"Um {self.noun} não pode ser relacionado a si mesmo."]}, status=status.HTTP_400_BAD_REQUEST)
        rows, seen = [], set()
        for item in items:
            values = {"note": str(item.get("note", "")).strip()[: rel.model._meta.get_field("note").max_length]}
            for extra in rel.extra:
                field = rel.model._meta.get_field(extra)
                value = str(item.get(extra, "") or field.get_default() or "").strip()
                if field.choices and value not in dict(field.choices) and not (field.blank and value == ""):
                    return Response({"items": [f"Valor inválido para “{field.verbose_name}”."]}, status=status.HTTP_400_BAD_REQUEST)
                values[extra] = value[: field.max_length]
            key = (item["target"], *[values[k] for k in rel.key if k != "target"])
            if key in seen:
                continue  # o mesmo registro (com o mesmo papel) só uma vez
            seen.add(key)
            rows.append((found[item["target"]], values))
        error = self.check_relations(obj, kind, rows)
        if error:
            return Response({"items": [error]}, status=status.HTTP_400_BAD_REQUEST)
        current = [(getattr(l, f"{rel.target}_id"), l.note, *[getattr(l, e) for e in rel.extra]) for l in rel.model.objects.filter(**{self.owner_attr: obj})]
        wanted = [(t.pk, v["note"], *[v[e] for e in rel.extra]) for t, v in rows]
        if current == wanted:
            return Response(self.relation_rows(obj, rel))
        if obj.status == PUBLISHED and request.META.get(CONFIRM) != "true":
            return conflict("confirmation_required", f"Este {self.noun} está publicado. Confirme para atualizar as relações públicas.")
        with transaction.atomic():
            rel.model.objects.filter(**{self.owner_attr: obj}).delete()
            rel.model.objects.bulk_create([rel.model(**{self.owner_attr: obj, rel.target: t, "order": i, **v}) for i, (t, v) in enumerate(rows)])
            audit.log_changed(request, obj, f"Alterou {rel.label} ({len(rows)} item(ns)).")
            refresh_owner(obj)  # pesquisa integrada: bulk_create não emite sinais
        return Response(self.relation_rows(obj, rel))


# ---------------------------------------------------------------- Personagens
class PersonViewSet(EditorialViewSet):
    perm_model = ("articles", "person")
    queryset = Person.objects.select_related("period", "cover_asset").prefetch_related("areas")
    serializer_class = PersonAdminSerializer
    ordering_fields = ["updated_at", "published_at", "created_at", "name"]
    text_fields = ("name", "summary", *Person.HTML_FIELDS)
    noun = "personagem"
    relation_types = {
        "articles": Relation(PersonArticle, "article", Article, "os artigos relacionados"),
        "themes": Relation(PersonTheme, "theme", Theme, "os temas relacionados"),
        "people": Relation(PersonRelation, "related", Person, "os personagens relacionados"),
        "books": Relation(PersonBook, "book", Book, "as leituras recomendadas"),
        "references": Relation(PersonReference, "reference", AcademicReference, "as fontes acadêmicas", extra=("role", "locator"), key=("target", "role")),
    }

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("period", "").isdigit():
            qs = qs.filter(period_id=p["period"])
        if p.get("area", "").isdigit():
            qs = qs.filter(areas__id=p["area"]).distinct()
        return qs

    def incoming_count(self, obj):
        return (obj.related_from.count() + obj.event_links.count() + obj.timeline_entries.count() + obj.glossary_links.count()
                + obj.document_links.count() + obj.authored_documents.count())

    def missing_for_publish(self, obj):
        missing = []
        if not obj.name.strip():
            missing.append("nome")
        if not obj.summary.strip():
            missing.append("breve apresentação")
        if not plain_text(obj.biography):
            missing.append("biografia")
        return missing

    @action(detail=False, methods=["post"])
    def preview(self, request):
        """Pré-visualização fiel (mesmo formato da API pública), sem gravar nada; relações salvas são incluídas."""
        if not (request.user.has_perm("articles.add_person") or request.user.has_perm("articles.change_person")):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        existing = Person.objects.filter(pk=d.get("id") or 0).first()
        probe = Person(pk=None, name=str(d.get("name", "")), slug=str(d.get("slug") or "previa"), summary=str(d.get("summary", "")),
                       cover_asset=MediaAsset.objects.filter(pk=d.get("cover_asset") or 0).first(), cover_alt=str(d.get("cover_alt", "")),
                       cover_credit=str(d.get("cover_credit", "")), image_kind=d.get("image_kind") or Person.ImageKind.ARTISTIC,
                       period=HistoricalPeriod.objects.filter(pk=d.get("period") or 0).first(), alternative_names=str(d.get("alternative_names", "")),
                       birth_place=str(d.get("birth_place", "")), death_place=str(d.get("death_place", "")), geographic_context=str(d.get("geographic_context", "")))
        from .sanitizer import sanitize_html
        for name in Person.HTML_FIELDS:
            setattr(probe, name, sanitize_html(str(d.get(name, ""))))
        for prefix, _ in Person.DATE_FIELDS:
            for key in ("year", "month", "day"):
                value = d.get(f"{prefix}_{key}")
                setattr(probe, f"{prefix}_{key}", int(value) if str(value).lstrip("-").isdigit() else None)
            setattr(probe, f"{prefix}_precision", d.get(f"{prefix}_precision") or "")
            setattr(probe, f"{prefix}_approx", bool(d.get(f"{prefix}_approx")))
            setattr(probe, f"{prefix}_label", str(d.get(f"{prefix}_label", "")))
        data = person_detail(probe, with_relations=False)
        data["areas"] = list(KnowledgeArea.objects.filter(pk__in=[a for a in d.get("areas", []) if isinstance(a, int)]).values_list("name", flat=True))
        if existing:
            full = person_detail(_with_relations(existing.pk))
            for key in ("articles", "themes", "people", "books", "references"):
                data[key] = full[key]
        data["updated_at"] = timezone.now()
        return Response(data)


def _with_relations(pk):
    """Mesmas pré-cargas da página pública, sem exigir que o personagem esteja publicado (pré-visualização)."""
    from ..encyclopedia import detail_queryset
    return Person.objects.select_related("period", "cover_asset").prefetch_related(*detail_queryset()._prefetch_related_lookups).get(pk=pk)


# ---------------------------------------------------------------- Eventos históricos
class EventAdminSerializer(DateFieldsMixin, serializers.ModelSerializer):
    date_prefixes = Event.DATE_FIELDS
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=200)
    expected_updated_at = serializers.DateTimeField(write_only=True, required=False)
    cover = serializers.SerializerMethodField()
    period_detail = serializers.SerializerMethodField()
    areas = serializers.PrimaryKeyRelatedField(many=True, queryset=KnowledgeArea.objects.all(), required=False)
    public_url = serializers.SerializerMethodField()
    dates = serializers.SerializerMethodField()
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = Event
        fields = (
            "id", "title", "slug", "kind", "kind_label", "cover_asset", "cover", "cover_alt", "cover_credit", "image_kind", "summary",
            *Event.HTML_FIELDS, "location", "geographic_context", "period", "period_detail", "areas", "featured", "seo_title", "seo_description",
            "status", "published_at", "created_at", "updated_at", "public_url", "dates", "expected_updated_at",
            *[f"{p}_{k}" for p, _ in Event.DATE_FIELDS for k in ("year", "month", "day", "precision", "approx", "label")],
        )
        read_only_fields = ("status", "published_at", "created_at", "updated_at")

    def get_cover(self, obj):
        return asset_image(obj.cover_asset, obj.cover_alt or obj.title, obj.cover_credit)

    def get_period_detail(self, obj):
        return {"id": obj.period.pk, "name": obj.period.name} if obj.period_id else None

    def get_public_url(self, obj):
        return f"/eventos/{obj.slug}" if obj.status == PUBLISHED else None

    def get_dates(self, obj):
        return {"start": date_payload(obj, "start"), "end": date_payload(obj, "end")}

    def validate(self, attrs):
        probe = self.validate_dates(attrs)
        if interval_error(date_values(probe, "start"), date_values(probe, "end")):
            raise serializers.ValidationError({"end_year": "O término não pode ser anterior ao início (considerando a precisão das datas)."})
        title = attrs.get("title", getattr(self.instance, "title", ""))
        if not str(title).strip():
            raise serializers.ValidationError({"title": "Informe o título."})
        if "slug" in attrs and not attrs["slug"] or not self.instance and not attrs.get("slug"):
            attrs["slug"] = unique_slug(Event, title, getattr(self.instance, "pk", None), 200)
        elif attrs.get("slug") and Event.objects.filter(slug=attrs["slug"]).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"slug": "Já existe um evento com este endereço."})
        return attrs


class EventViewSet(EditorialViewSet):
    perm_model = ("articles", "event")
    queryset = Event.objects.select_related("period", "cover_asset").prefetch_related("areas")
    serializer_class = EventAdminSerializer
    ordering_fields = ["updated_at", "published_at", "created_at", "title", "start_sort"]
    text_fields = ("title", "summary", *Event.HTML_FIELDS)
    title_attr = "title"
    owner_attr = "event"
    noun = "evento"
    relation_types = {
        "people": Relation(EventPerson, "person", Person, "os personagens envolvidos", extra=("role",)),
        "events": Relation(EventRelation, "related", Event, "os eventos relacionados", extra=("kind",)),
        "articles": Relation(EventArticle, "article", Article, "os artigos relacionados"),
        "themes": Relation(EventTheme, "theme", Theme, "os temas relacionados"),
        "books": Relation(EventBook, "book", Book, "as leituras recomendadas"),
        "references": Relation(EventReference, "reference", AcademicReference, "as fontes acadêmicas", extra=("role", "locator"), key=("target", "role")),
    }

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("period", "").isdigit():
            qs = qs.filter(period_id=p["period"])
        if p.get("area", "").isdigit():
            qs = qs.filter(areas__id=p["area"]).distinct()
        if p.get("kind"):
            qs = qs.filter(kind=p["kind"])
        return qs

    def incoming_count(self, obj):
        return obj.related_from.count() + obj.timeline_entries.count() + obj.glossary_links.count() + obj.document_links.count() + obj.origin_documents.count()

    def check_relations(self, obj, kind, rows):
        """Coerência recíproca: se o outro evento já registra este, o tipo precisa ser o inverso (antecedente ↔ consequência)."""
        if kind != "events":
            return None
        labels = dict(EventRelationKind.choices)
        reverse = {r.event_id: r.kind for r in EventRelation.objects.filter(related=obj, event__in=[t for t, _ in rows])}
        for target, values in rows:
            if target.pk in reverse and reverse[target.pk] != EVENT_RELATION_INVERSE[values["kind"]]:
                expected = labels[EVENT_RELATION_INVERSE[reverse[target.pk]]].lower()
                return f"“{target.title}” já registra este evento como {labels[reverse[target.pk]].lower()}; aqui ele deve ser “{expected}”."
        return None

    def missing_for_publish(self, obj):
        missing = []
        if not obj.title.strip():
            missing.append("título")
        if not obj.summary.strip():
            missing.append("apresentação breve")
        if not any(plain_text(getattr(obj, f)) for f in Event.HTML_FIELDS):
            missing.append("ao menos uma seção de texto")
        return missing

    @action(detail=False, methods=["post"])
    def preview(self, request):
        """Pré-visualização fiel (mesmo formato da API pública), sem gravar nada; relações salvas são incluídas."""
        if not (request.user.has_perm("articles.add_event") or request.user.has_perm("articles.change_event")):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        existing = Event.objects.filter(pk=d.get("id") or 0).first()
        probe = Event(pk=None, title=str(d.get("title", "")), slug=str(d.get("slug") or "previa"), summary=str(d.get("summary", "")),
                      kind=d.get("kind") if d.get("kind") in dict(Event._meta.get_field("kind").choices) else "other",
                      cover_asset=MediaAsset.objects.filter(pk=d.get("cover_asset") or 0).first(), cover_alt=str(d.get("cover_alt", "")),
                      cover_credit=str(d.get("cover_credit", "")), image_kind=d.get("image_kind") or Person.ImageKind.ILLUSTRATIVE,
                      period=HistoricalPeriod.objects.filter(pk=d.get("period") or 0).first(),
                      location=str(d.get("location", "")), geographic_context=str(d.get("geographic_context", "")))
        from .sanitizer import sanitize_html
        for name in Event.HTML_FIELDS:
            setattr(probe, name, sanitize_html(str(d.get(name, ""))))
        for prefix, _ in Event.DATE_FIELDS:
            for key in ("year", "month", "day"):
                value = d.get(f"{prefix}_{key}")
                setattr(probe, f"{prefix}_{key}", int(value) if str(value).lstrip("-").isdigit() else None)
            setattr(probe, f"{prefix}_precision", d.get(f"{prefix}_precision") or "")
            setattr(probe, f"{prefix}_approx", bool(d.get(f"{prefix}_approx")))
            setattr(probe, f"{prefix}_label", str(d.get(f"{prefix}_label", "")))
        data = event_detail(probe, with_relations=False)
        data["areas"] = list(KnowledgeArea.objects.filter(pk__in=[a for a in d.get("areas", []) if isinstance(a, int)]).values_list("name", flat=True))
        if existing:
            full = event_detail(Event.objects.select_related("period", "cover_asset").prefetch_related(*event_detail_prefetches()).get(pk=existing.pk))
            for key in ("people", "events", "articles", "themes", "books", "references"):
                data[key] = full[key]
        data["updated_at"] = timezone.now()
        return Response(data)


# ---------------------------------------------------------------- Linha do tempo (Etapa C, migration 0014)
TL = TimelineEntry.Kind
TL_KIND_TEXT = {TL.EVENT: "Este evento já está na linha do tempo.", TL.BIRTH: "O nascimento deste personagem já está na linha do tempo.",
                TL.DEATH: "O falecimento deste personagem já está na linha do tempo.", TL.LIFE: "A vida deste personagem já está na linha do tempo."}


def timeline_issues(entry):
    """Por que um marco não aparece no site (lista vazia = visível)."""
    src = entry.source
    issues = []
    if src is None or src.status != PUBLISHED:
        issues.append("O registro original não está publicado.")
    if not entry.date_known():
        issues.append("A data correspondente é desconhecida no registro original.")
    if entry.status != PUBLISHED:
        issues.append("A apresentação ainda não foi autorizada.")
    return issues


class TimelineEntryAdminSerializer(serializers.ModelSerializer):
    """Marco = associação a um registro existente; datas e textos são sempre lidos do original (nada é duplicado)."""
    expected_updated_at = serializers.DateTimeField(required=False, write_only=True)
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    source = serializers.SerializerMethodField()
    date = serializers.SerializerMethodField()
    public = serializers.SerializerMethodField()
    issues = serializers.SerializerMethodField()

    class Meta:
        model = TimelineEntry
        fields = ["id", "kind", "kind_label", "event", "person", "status", "featured", "priority", "published_at", "created_at", "updated_at",
                  "expected_updated_at", "source", "date", "public", "issues"]
        read_only_fields = ["status", "published_at", "created_at", "updated_at"]
        validators = []  # duplicidade tratada em validate(), com mensagem clara

    def get_source(self, obj):
        src = obj.source
        if obj.kind == TL.EVENT:
            return {"type": "event", "id": src.pk, "title": src.title, "subtitle": src.get_kind_display(), "status": src.status, "public": src.status == PUBLISHED,
                    "image": (asset_image(src.cover_asset) or {}).get("url"), "period": src.period.name if src.period_id else "",
                    "admin_url": f"/painel-admin/eventos/{src.pk}/editar", "public_url": f"/eventos/{src.slug}" if src.status == PUBLISHED else None}
        return {"type": "person", "id": src.pk, "title": src.name, "subtitle": "Personagem", "status": src.status, "public": src.status == PUBLISHED,
                "image": (asset_image(src.cover_asset) or {}).get("url"), "period": src.period.name if src.period_id else "",
                "admin_url": f"/painel-admin/personagens/{src.pk}/editar", "public_url": f"/personagens/{src.slug}" if src.status == PUBLISHED else None}

    def get_date(self, obj):
        src = obj.source
        if obj.kind == TL.EVENT:
            a, b = date_payload(src, "start"), date_payload(src, "end")
        else:
            a, b = date_payload(src, "birth"), date_payload(src, "death")
            a, b = (a, None) if obj.kind == TL.BIRTH else (None, b) if obj.kind == TL.DEATH else (a, b)
        labels = [d["label"] for d in (a, b) if d]
        return {"label": " – ".join(dict.fromkeys(labels)), "key": getattr(obj, "tl_key", None)}

    def get_public(self, obj):
        return not timeline_issues(obj)

    def get_issues(self, obj):
        return timeline_issues(obj)

    def validate(self, attrs):
        if self.instance is not None:
            for name in ("kind", "event", "person"):
                if name in attrs and attrs[name] != getattr(self.instance, name):
                    raise serializers.ValidationError({name: "O registro associado e o tipo de marco não mudam; remova o marco e adicione outro."})
            return attrs
        kind, event, person = attrs.get("kind"), attrs.get("event"), attrs.get("person")
        if kind == TL.EVENT and (not event or person):
            raise serializers.ValidationError({"event": "Selecione um evento existente."})
        if kind in TimelineEntry.PERSON_KINDS and (not person or event):
            raise serializers.ValidationError({"person": "Selecione um personagem existente."})
        if (TimelineEntry.objects.filter(event=event).exists() if kind == TL.EVENT else TimelineEntry.objects.filter(person=person, kind=kind).exists()):
            raise serializers.ValidationError({"duplicate": TL_KIND_TEXT[kind]})
        if not TimelineEntry(kind=kind, event=event, person=person).date_known():
            raise serializers.ValidationError({"undated": "A data correspondente é desconhecida no registro original. Complete a data no cadastro original; a linha do tempo não cria nem altera datas."})
        return attrs


class TimelineEntryViewSet(EditorialViewSet):
    """/admin/timeline/ — gerenciamento editorial da Linha do tempo.

    Editor: adiciona marcos (sempre rascunho) e remove marcos não autorizados. Publicador: autoriza e retira da apresentação
    pública (publish_timelineentry). Administrador: destaques e prioridade (feature_timelineentry) e controle total.
    Datas e ordem cronológica nunca são alteradas aqui."""
    perm_model = ("articles", "timelineentry")
    queryset = TimelineEntry.objects.select_related("event__period", "event__cover_asset", "person__period", "person__cover_asset")
    serializer_class = TimelineEntryAdminSerializer
    ordering_fields = ["tl_key", "updated_at", "created_at", "priority"]
    ordering = ["tl_key", "tl_title", "tl_rank", "id"]
    title_attr = "display_title"
    noun = "marco"

    @property
    def action_perms(self):
        return {**super().action_perms, "destroy": [self.perm("change")], "preview": [self.perm("view")]}

    def get_queryset(self):
        from ..timeline import annotate_entries, year_range
        qs = annotate_entries(self.queryset.all())
        p = self.request.query_params
        if p.get("status") in {"draft", "published"}:
            qs = qs.filter(status=p["status"])
        if p.get("featured") in {"1", "true"}:
            qs = qs.filter(featured=True)
        if p.get("kind") in TL.values:
            qs = qs.filter(kind=p["kind"])
        if p.get("source") == "event":
            qs = qs.filter(kind=TL.EVENT)
        elif p.get("source") == "person":
            qs = qs.filter(kind__in=TimelineEntry.PERSON_KINDS)
        if p.get("period", "").isdigit():
            qs = qs.filter(Q(event__period_id=p["period"]) | Q(person__period_id=p["period"]))
        visible = Q(status=PUBLISHED, tl_key__isnull=False) & (Q(kind=TL.EVENT, event__status=PUBLISHED) | Q(kind__in=TimelineEntry.PERSON_KINDS, person__status=PUBLISHED))
        if p.get("visibility") == "public":
            qs = qs.filter(visible)
        elif p.get("visibility") == "hidden":
            qs = qs.exclude(visible)
        lo, hi = year_range(p)
        if lo is not None:
            qs = qs.filter(tl_hi__gte=lo)
        if hi is not None:
            qs = qs.filter(tl_lo__lte=hi)
        for word in fold(p.get("search", "").strip()[:100]).split():
            qs = qs.filter(Q(event__search_text__contains=word) | Q(person__search_text__contains=word))
        return qs

    def snapshot(self, obj, kind):
        return  # o marco não tem texto próprio: o histórico fica no registro de auditoria

    def create(self, request, *args, **kwargs):
        if (request.data.get("featured") or request.data.get("priority")) and not request.user.has_perm(self.perm("feature")):
            return Response({"detail": "Somente o administrador gerencia destaques e prioridades."}, status=status.HTTP_403_FORBIDDEN)
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        """Somente destaque e prioridade (administrador). Não altera a ordem cronológica nem o registro original."""
        instance = self.get_object()
        if is_background(request):
            return conflict("autosave_not_allowed", "Marcos da linha do tempo não são salvos automaticamente.")
        ser = self.get_serializer(instance, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        expected = data.pop("expected_updated_at", None)
        if expected and expected != instance.updated_at:
            return conflict("edit_conflict", "Este marco foi alterado por outra pessoa ou em outra janela. Recarregue para ver a versão mais recente.", current_updated_at=instance.updated_at)
        changed = {k: v for k, v in data.items() if k in ("featured", "priority") and getattr(instance, k) != v}
        if not changed:
            return Response(self.get_serializer(self.get_queryset().get(pk=instance.pk)).data)
        if not request.user.has_perm(self.perm("feature")):
            return Response({"detail": "Somente o administrador gerencia destaques e prioridades."}, status=status.HTTP_403_FORBIDDEN)
        if "priority" in changed and not 0 <= changed["priority"] <= 9:
            return Response({"priority": ["Use uma prioridade de 0 a 9."]}, status=status.HTTP_400_BAD_REQUEST)
        message = audit.changed_fields_message(instance, changed, labels_of(TimelineEntry, list(changed)))
        for k, v in changed.items():
            setattr(instance, k, v)
        instance.save(update_fields=[*changed, "updated_at"])
        audit.log_changed(request, instance, message)
        return Response(self.get_serializer(self.get_queryset().get(pk=instance.pk)).data)

    def missing_for_publish(self, obj):
        return [i for i in timeline_issues(obj) if "autorizada" not in i]

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        """Autoriza a apresentação pública. Exige registro original publicado e data conhecida (nada é promovido automaticamente)."""
        obj = self.get_object()
        missing = self.missing_for_publish(obj)
        if missing:
            return Response({"detail": "Não é possível autorizar: " + " ".join(missing), "code": "incomplete"}, status=status.HTTP_400_BAD_REQUEST)
        if obj.status != PUBLISHED:
            obj.status = PUBLISHED
            obj.save()
            audit.log_changed(request, obj, "Apresentação autorizada na linha do tempo.")
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)

    @action(detail=True, methods=["post"])
    def unpublish(self, request, pk=None):
        obj = self.get_object()
        if obj.status == PUBLISHED:
            obj.status = EditorialStatus.DRAFT
            obj.save()
            audit.log_changed(request, obj, "Retirado da apresentação pública (voltou para rascunho).")
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data)

    @action(detail=False, methods=["get"])
    def preview(self, request):
        """Pré-visualização no formato público. modo=publico: exatamente o que o site mostra; padrão: também os marcos
        ainda não autorizados (cujo registro original está publicado), marcados com authorized=false. Nada é gravado."""
        from ..pagination import PublicPagination
        from ..timeline import annotate_entries, filter_entries, ordered, page_payload, public_entries, scale_payload, with_sources
        p = request.query_params
        if p.get("modo") == "publico":
            base = public_entries()
        else:
            base = annotate_entries(TimelineEntry.objects.filter(Q(kind=TL.EVENT, event__status=PUBLISHED) | Q(kind__in=TimelineEntry.PERSON_KINDS, person__status=PUBLISHED)))
        paginator = PublicPagination()
        paginator.page_size = 20
        page = paginator.paginate_queryset(ordered(with_sources(filter_entries(base, p)), p), request, view=self)
        items, related = page_payload(page)
        status_of = {e.pk: e.status for e in page}
        for item in items:
            item["authorized"] = status_of[item["entry"]] == PUBLISHED
        response = paginator.get_paginated_response(items)
        response.data["related"] = related
        response.data["scale"] = scale_payload(base, p)
        return response


# ---------------------------------------------------------------- Glossário (Etapa D, migration 0015)
class GlossaryTermAdminSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=180)
    expected_updated_at = serializers.DateTimeField(write_only=True, required=False)
    cover = serializers.SerializerMethodField()
    period_detail = serializers.SerializerMethodField()
    areas = serializers.PrimaryKeyRelatedField(many=True, queryset=KnowledgeArea.objects.all(), required=False)
    area_names = serializers.SerializerMethodField()
    public_url = serializers.SerializerMethodField()

    class Meta:
        model = GlossaryTerm
        fields = (
            "id", "term", "slug", "alternative_names", "synonyms", "initial", "cover_asset", "cover", "cover_alt", "cover_credit", "image_kind", "summary",
            *GlossaryTerm.HTML_FIELDS, "period", "period_detail", "areas", "area_names", "featured", "seo_title", "seo_description",
            "status", "published_at", "created_at", "updated_at", "public_url", "expected_updated_at",
        )
        read_only_fields = ("status", "published_at", "created_at", "updated_at", "initial")

    def get_cover(self, obj):
        return asset_image(obj.cover_asset, obj.cover_alt or obj.term, obj.cover_credit)

    def get_period_detail(self, obj):
        return {"id": obj.period.pk, "name": obj.period.name} if obj.period_id else None

    def get_area_names(self, obj):
        return [a.name for a in obj.areas.all()]

    def get_public_url(self, obj):
        return f"/glossario/{obj.slug}" if obj.status == PUBLISHED else None

    def validate(self, attrs):
        term = attrs.get("term", getattr(self.instance, "term", ""))
        if not str(term).strip():
            raise serializers.ValidationError({"term": "Informe o termo principal."})
        duplicate = GlossaryTerm.objects.filter(sort_key=fold(term).strip()).exclude(pk=getattr(self.instance, "pk", None)).first()
        if duplicate:  # “Ágape” e “agape” são o mesmo termo: não duplicar cadastros
            raise serializers.ValidationError({"term": f"Já existe o termo “{duplicate.term}” no glossário."})
        if "slug" in attrs and not attrs["slug"] or not self.instance and not attrs.get("slug"):
            attrs["slug"] = unique_slug(GlossaryTerm, term, getattr(self.instance, "pk", None), 180)
        elif attrs.get("slug") and GlossaryTerm.objects.filter(slug=attrs["slug"]).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"slug": "Já existe um termo com este endereço."})
        return attrs


class GlossaryTermViewSet(EditorialViewSet):
    """/admin/glossary/ — mesmo ciclo editorial de Personagens e Eventos (rascunho, autosave, conflito, versões, publicação)."""
    perm_model = ("articles", "glossaryterm")
    queryset = GlossaryTerm.objects.select_related("period", "cover_asset").prefetch_related("areas")
    serializer_class = GlossaryTermAdminSerializer
    ordering_fields = ["updated_at", "published_at", "created_at", "sort_key"]
    text_fields = ("term", "alternative_names", "synonyms", "summary", *GlossaryTerm.HTML_FIELDS)
    title_attr = "term"
    owner_attr = "term"
    noun = "termo"
    relation_types = {
        "terms": Relation(GlossaryRelation, "related", GlossaryTerm, "os termos relacionados"),
        "articles": Relation(GlossaryArticle, "article", Article, "os artigos relacionados"),
        "themes": Relation(GlossaryTheme, "theme", Theme, "os temas relacionados"),
        "people": Relation(GlossaryPerson, "person", Person, "os personagens relacionados"),
        "events": Relation(GlossaryEvent, "event", Event, "os eventos relacionados"),
        "books": Relation(GlossaryBook, "book", Book, "as leituras recomendadas"),
        "references": Relation(GlossaryReference, "reference", AcademicReference, "as fontes acadêmicas", extra=("role", "locator"), key=("target", "role")),
    }

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("period", "").isdigit():
            qs = qs.filter(period_id=p["period"])
        if p.get("area", "").isdigit():
            qs = qs.filter(areas__id=p["area"]).distinct()
        if len(p.get("letter", "")) == 1:
            qs = qs.filter(initial=p["letter"].upper())
        return qs

    def incoming_count(self, obj):
        return obj.related_from.count() + obj.document_links.count()

    def missing_for_publish(self, obj):
        missing = []
        if not obj.term.strip():
            missing.append("termo principal")
        if not obj.summary.strip():
            missing.append("definição breve")
        return missing  # explicação, etimologia, contexto e exemplos são opcionais (definições curtas são legítimas)

    @action(detail=False, methods=["post"])
    def preview(self, request):
        """Pré-visualização fiel (mesmo formato da API pública), sem gravar nada; relações salvas são incluídas."""
        from ..glossary import detail_prefetches, term_detail
        from .sanitizer import sanitize_html
        if not (request.user.has_perm("articles.add_glossaryterm") or request.user.has_perm("articles.change_glossaryterm")):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        existing = GlossaryTerm.objects.filter(pk=d.get("id") or 0).first()
        kinds = dict(GlossaryTerm._meta.get_field("image_kind").choices)
        probe = GlossaryTerm(pk=None, term=str(d.get("term", "")), slug=str(d.get("slug") or "previa"), summary=str(d.get("summary", "")),
                             alternative_names=str(d.get("alternative_names", "")), synonyms=str(d.get("synonyms", "")),
                             cover_asset=MediaAsset.objects.filter(pk=d.get("cover_asset") or 0).first(), cover_alt=str(d.get("cover_alt", "")),
                             cover_credit=str(d.get("cover_credit", "")), image_kind=d.get("image_kind") if d.get("image_kind") in kinds else "conceptual",
                             period=HistoricalPeriod.objects.filter(pk=d.get("period") or 0).first())
        for name in GlossaryTerm.HTML_FIELDS:
            setattr(probe, name, sanitize_html(str(d.get(name, ""))))
        data = term_detail(probe, with_relations=False)
        data["areas"] = list(KnowledgeArea.objects.filter(pk__in=[a for a in d.get("areas", []) if isinstance(a, int)]).values_list("name", flat=True))
        if existing:
            full = term_detail(GlossaryTerm.objects.select_related("period", "cover_asset").prefetch_related("areas", *detail_prefetches()).get(pk=existing.pk))
            for key in ("terms", "articles", "themes", "people", "events", "books", "references"):
                data[key] = full[key]
        data["updated_at"] = timezone.now()
        return Response(data)


# ---------------------------------------------------------------- Documentos históricos (Etapa E, migration 0016)
class DocumentTypeAdminSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=90)
    documents_count = serializers.SerializerMethodField()

    class Meta:
        model = DocumentType
        fields = ("id", "name", "slug", "order", "documents_count")

    def get_documents_count(self, obj):
        return obj.documents.count()

    def validate(self, attrs):
        if not attrs.get("slug") and (attrs.get("name") or not self.instance):
            attrs["slug"] = unique_slug(DocumentType, attrs.get("name") or self.instance.name, getattr(self.instance, "pk", None), 90)
        return attrs


class DocumentTypeViewSet(SimpleAdminViewSet):
    """Tipos de documento: administráveis (novos tipos sem alterar código); exclusão bloqueada se houver documentos."""
    perm_model = ("articles", "documenttype")
    queryset = DocumentType.objects.all()
    serializer_class = DocumentTypeAdminSerializer
    pagination_class = AdminOptionalPagination
    ordering = ["order", "name"]
    ordering_fields = ["order", "name"]


DOC_DATE_FIELDS = [f"{p}_{k}" for p, _ in HistoricalDocument.DATE_FIELDS for k in ("year", "month", "day", "precision", "approx", "label")]
DOC_RIGHTS_FIELDS = [f"{p}_{k}" for p, _ in HistoricalDocument.RIGHTS_ASPECTS for k in ("rights", "license", "license_url", "credit", "evidence", "verified_on")]
DOC_FIELDS = (
    "title", "original_title", "alternative_titles", "slug", "doc_type", "original_language", "authorship", "author_name", "author_person",
    "period", "place_of_origin", "origin_event", "citation_unit", "numbering", "summary", *HistoricalDocument.EDITORIAL_FIELDS,
    "repository", "repository_kind", "collection", "shelfmark", "source_url", "rights_page_url", "accessed_on", "consulted_edition",
    "required_credit", "provenance_notes", "original_text", "transcription", "transcription_author", "transcription_edition",
    "transcription_institution", "transcription_reference", "transcription_version", "translation", "translation_kind", "translation_author",
    "translation_edition", "translation_institution", "translation_reference", "translation_version", "translation_notes", "file_enabled",
    "cover_asset", "cover_alt", "cover_credit", "cover_source", "image_kind", "featured", "seo_title", "seo_description",
    *DOC_DATE_FIELDS, *DOC_RIGHTS_FIELDS,
)


def doc_rights_check(doc):
    """Por aspecto: situação e o que falta para a exibição pública (o painel mostra; o backend aplica)."""
    return {prefix: {"label": label, "public": rights_clear(doc, prefix), "missing": rights_problems(doc, prefix)}
            for prefix, label in HistoricalDocument.RIGHTS_ASPECTS}


class HistoricalDocumentAdminSerializer(DateFieldsMixin, serializers.ModelSerializer):
    date_prefixes = HistoricalDocument.DATE_FIELDS
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=220)
    expected_updated_at = serializers.DateTimeField(write_only=True, required=False)
    areas = serializers.PrimaryKeyRelatedField(many=True, queryset=KnowledgeArea.objects.all(), required=False)
    cover = serializers.SerializerMethodField()
    period_detail = serializers.SerializerMethodField()
    type_detail = serializers.SerializerMethodField()
    area_names = serializers.SerializerMethodField()
    author_detail = serializers.SerializerMethodField()
    event_detail = serializers.SerializerMethodField()
    transcription_reference_detail = serializers.SerializerMethodField()
    translation_reference_detail = serializers.SerializerMethodField()
    file_info = serializers.SerializerMethodField()
    rights_check = serializers.SerializerMethodField()
    public_url = serializers.SerializerMethodField()
    dates = serializers.SerializerMethodField()

    class Meta:
        model = HistoricalDocument
        fields = ("id", *DOC_FIELDS, "areas", "status", "published_at", "created_at", "updated_at", "expected_updated_at", "cover", "period_detail",
                  "type_detail", "area_names", "author_detail", "event_detail", "transcription_reference_detail", "translation_reference_detail",
                  "file_info", "rights_check", "public_url", "dates")
        read_only_fields = ("status", "published_at", "created_at", "updated_at")

    def get_cover(self, obj):
        return asset_image(obj.cover_asset, obj.cover_alt or obj.title, obj.cover_credit)

    def get_period_detail(self, obj):
        return {"id": obj.period.pk, "name": obj.period.name} if obj.period_id else None

    def get_type_detail(self, obj):
        return {"id": obj.doc_type.pk, "name": obj.doc_type.name} if obj.doc_type_id else None

    def get_area_names(self, obj):
        return [a.name for a in obj.areas.all()]

    def get_author_detail(self, obj):
        return lookup_item(obj.author_person) if obj.author_person_id else None

    def get_event_detail(self, obj):
        return lookup_item(obj.origin_event) if obj.origin_event_id else None

    def get_transcription_reference_detail(self, obj):
        return lookup_item(obj.transcription_reference) if obj.transcription_reference_id else None

    def get_translation_reference_detail(self, obj):
        return lookup_item(obj.translation_reference) if obj.translation_reference_id else None

    def get_file_info(self, obj):
        if not obj.file:
            return None
        return {"name": obj.file_name, "size": obj.file_size, "sha256": obj.file_sha256, "enabled": obj.file_enabled, "public": obj.status == PUBLISHED and obj.public_file()}

    def get_rights_check(self, obj):
        return doc_rights_check(obj)

    def get_public_url(self, obj):
        return f"/documentos/{obj.slug}" if obj.status == PUBLISHED else None

    def get_dates(self, obj):
        return {"start": date_payload(obj, "start"), "end": date_payload(obj, "end")}

    def validate(self, attrs):
        probe = self.validate_dates(attrs)
        if interval_error(date_values(probe, "start"), date_values(probe, "end")):
            raise serializers.ValidationError({"end_year": "O fim do intervalo não pode ser anterior à data inicial (considerando a precisão)."})
        title = attrs.get("title", getattr(self.instance, "title", ""))
        if not str(title).strip():
            raise serializers.ValidationError({"title": "Informe o título."})
        if attrs.get("accessed_on") and not (attrs.get("source_url") or getattr(self.instance, "source_url", "")):
            raise serializers.ValidationError({"accessed_on": "A data de acesso se refere à página oficial do documento: informe o endereço."})
        if "slug" in attrs and not attrs["slug"] or not self.instance and not attrs.get("slug"):
            attrs["slug"] = unique_slug(HistoricalDocument, title, getattr(self.instance, "pk", None), 220)
        elif attrs.get("slug") and HistoricalDocument.objects.filter(slug=attrs["slug"]).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"slug": "Já existe um documento com este endereço."})
        return attrs


def document_probe(data, existing=None):
    """Documento não gravado com os valores do formulário (pré-visualização fiel, mesmas regras de direitos)."""
    from django.utils.dateparse import parse_date
    probe = HistoricalDocument(pk=None, slug=str(data.get("slug") or "previa"))
    for name in DOC_FIELDS:
        if name == "slug" or name not in data:
            continue
        field = HistoricalDocument._meta.get_field(name)
        value = data.get(name)
        if field.is_relation:
            setattr(probe, name, field.related_model.objects.filter(pk=value if isinstance(value, int) else 0).first())
        elif isinstance(field, models.BooleanField):
            setattr(probe, name, bool(value))
        elif isinstance(field, models.DateField):
            setattr(probe, name, parse_date(str(value)) if value else None)
        elif isinstance(field, (models.IntegerField, models.PositiveSmallIntegerField)):
            setattr(probe, name, int(value) if str(value).lstrip("-").isdigit() else None)
        elif field.choices:
            setattr(probe, name, value if value in dict(field.choices) else field.get_default())
        else:
            setattr(probe, name, str(value or ""))
    from .sanitizer import sanitize_html
    for name in HistoricalDocument.HTML_FIELDS:
        setattr(probe, name, sanitize_html(getattr(probe, name) or ""))
    if existing and existing.file:
        probe.file, probe.file_name, probe.file_size = existing.file, existing.file_name, existing.file_size
    return probe


class HistoricalDocumentViewSet(EditorialViewSet):
    """/admin/documents/ — ciclo editorial completo + arquivo PDF privado (/admin/documents/<id>/file/)."""
    perm_model = ("articles", "historicaldocument")
    queryset = HistoricalDocument.objects.select_related(
        "doc_type", "period", "cover_asset", "author_person", "origin_event", "transcription_reference", "translation_reference").prefetch_related("areas")
    serializer_class = HistoricalDocumentAdminSerializer
    ordering_fields = ["updated_at", "published_at", "created_at", "sort_key", "start_sort"]
    text_fields = ("title", "original_title", "alternative_titles", "summary", *HistoricalDocument.HTML_FIELDS)
    title_attr = "title"
    owner_attr = "document"
    noun = "documento"
    relation_types = {
        "documents": Relation(DocumentRelation, "related", HistoricalDocument, "os documentos relacionados"),
        "people": Relation(DocumentPerson, "person", Person, "os personagens relacionados"),
        "events": Relation(DocumentEvent, "event", Event, "os eventos relacionados"),
        "terms": Relation(DocumentGlossary, "term", GlossaryTerm, "os termos do glossário"),
        "articles": Relation(DocumentArticle, "article", Article, "os artigos relacionados"),
        "themes": Relation(DocumentTheme, "theme", Theme, "os temas relacionados"),
        "books": Relation(DocumentBook, "book", Book, "as leituras recomendadas"),
        "references": Relation(DocumentReference, "reference", AcademicReference, "as fontes acadêmicas", extra=("role", "locator_kind", "locator"), key=("target", "role")),
    }

    @property
    def action_perms(self):
        perms = dict(super().action_perms)
        perms["file"] = [self.perm("view")]  # envio e remoção conferem change/publish dentro da ação
        return perms

    def get_throttles(self):
        if self.action == "file" and self.request.method == "POST":
            from .security import UploadThrottle
            return [UploadThrottle()]
        return super().get_throttles()

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        for param, field in (("period", "period_id"), ("doc_type", "doc_type_id")):
            if p.get(param, "").isdigit():
                qs = qs.filter(**{field: p[param]})
        if p.get("area", "").isdigit():
            qs = qs.filter(areas__id=p["area"]).distinct()
        return qs

    def incoming_count(self, obj):
        return obj.related_from.count()

    def missing_for_publish(self, obj):
        missing = []
        if not obj.title.strip():
            missing.append("título")
        if not obj.summary.strip():
            missing.append("resumo")
        if not obj.doc_type_id:
            missing.append("tipo de documento")
        if not (obj.source_url or any(plain_text(getattr(obj, f)) for f in HistoricalDocument.EDITORIAL_FIELDS)):
            missing.append("conteúdo editorial ou página oficial do acervo")
        if obj.source_url and not obj.accessed_on:
            missing.append("data de acesso à página oficial")
        if plain_text(obj.transcription) and not (obj.transcription_author or obj.transcription_edition or obj.transcription_reference_id):
            missing.append("identificação da transcrição (responsável, edição ou referência)")
        if plain_text(obj.translation) and not (obj.translation_kind and (obj.translation_author or obj.translation_edition or obj.translation_reference_id)):
            missing.append("identificação da tradução (natureza e tradutor, edição ou referência)")
        return missing

    @action(detail=True, methods=["get", "post", "delete"], url_path="file", parser_classes=[MultiPartParser, FormParser])
    def file(self, request, pk=None):
        """GET: o PDF para conferência no painel. POST: envia/substitui (validado). DELETE: remove."""
        from django.http import FileResponse
        from .pdfs import PdfRejected, validate_pdf
        doc = self.get_object()
        if request.method == "GET":
            if not doc.file:
                return Response({"detail": "Este documento não tem arquivo."}, status=status.HTTP_404_NOT_FOUND)
            response = FileResponse(doc.file.open("rb"), content_type="application/pdf", filename=doc.file_name or "documento.pdf")
            response["X-Content-Type-Options"] = "nosniff"
            response["Cache-Control"] = "private, no-store"
            return response
        if not request.user.has_perm(self.perm("change")):
            return Response({"detail": "Você não tem permissão para alterar este documento."}, status=status.HTTP_403_FORBIDDEN)
        if doc.status == PUBLISHED:
            if not request.user.has_perm(self.perm("publish")):
                return Response({"detail": "Este documento está publicado. Somente quem publica pode alterá-lo."}, status=status.HTTP_403_FORBIDDEN)
            if request.META.get(CONFIRM) != "true":
                return conflict("confirmation_required", "Este documento está publicado. Confirme para alterar o arquivo público.")
        old = doc.file.name if doc.file else ""
        if request.method == "DELETE":
            if not old:
                return Response(status=status.HTTP_204_NO_CONTENT)
            doc.file, doc.file_name, doc.file_size, doc.file_sha256, doc.file_enabled = "", "", 0, "", False
            doc.save()
            transaction.on_commit(lambda: doc.file.storage.delete(old))
            audit.log_changed(request, doc, "Removeu o arquivo PDF.")
            return Response(self.get_serializer(self.get_queryset().get(pk=doc.pk)).data)
        upload = request.FILES.get("file")
        if not upload:
            return Response({"file": ["Selecione um arquivo PDF."]}, status=status.HTTP_400_BAD_REQUEST)
        try:
            data, name, digest = validate_pdf(upload)
        except PdfRejected as error:
            return Response({"file": [str(error)]}, status=status.HTTP_400_BAD_REQUEST)
        from django.core.files.base import ContentFile
        with transaction.atomic():
            doc.file.save(name, ContentFile(data), save=False)
            doc.file_name, doc.file_size, doc.file_sha256 = name, len(data), digest
            doc.save()
            if old:
                storage = doc.file.storage
                transaction.on_commit(lambda: storage.delete(old))
            audit.log_changed(request, doc, f"Enviou o arquivo PDF ({name}).")
        return Response(self.get_serializer(self.get_queryset().get(pk=doc.pk)).data)

    @action(detail=False, methods=["post"])
    def preview(self, request):
        """Pré-visualização fiel (mesmo formato e mesmas regras de direitos da API pública), sem gravar nada."""
        from ..documents import detail_prefetches, document_detail
        if not (request.user.has_perm("articles.add_historicaldocument") or request.user.has_perm("articles.change_historicaldocument")):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        existing = HistoricalDocument.objects.filter(pk=d.get("id") or 0).first()
        probe = document_probe(d, existing)
        data = document_detail(probe, with_relations=False)
        data["areas"] = list(KnowledgeArea.objects.filter(pk__in=[a for a in d.get("areas", []) if isinstance(a, int)]).values_list("name", flat=True))
        if existing:
            full = document_detail(HistoricalDocument.objects.select_related("doc_type", "period", "cover_asset", "author_person").prefetch_related("areas", *detail_prefetches()).get(pk=existing.pk))
            for key in ("documents", "people", "events", "terms", "articles", "themes", "books", "references"):
                data[key] = full[key]
            if data["file"]:
                data["file"] = {**data["file"], "url": None, "download_url": None, "preview_only": True}
        data["rights_check"] = doc_rights_check(probe)
        data["updated_at"] = timezone.now()
        return Response(data)
