import csv
import io
import unicodedata
from datetime import timedelta

from django.contrib.admin.models import LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.db.models.deletion import ProtectedError
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.pagination import PageNumberPagination

from ..pagination import StableOrderingFilter
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .. import ad_rules
from ..models import AdPlacement, HomeSettings, AdminSession, Article, ArticleBook, ArticleRevision, Book, Category, Comment, ContactMessage, MediaAsset, NewsletterSubscriber, Theme
from . import audit
from .images import ImageRejected, create_asset, delete_files, usage as media_usage
from .sanitizer import plain_text, sanitize_html
from ..serializers import article_books
from ..citations import cited_references
from ..search_signals import refresh_owner
from ..user_sessions import UserSessionAuthentication
from .security import (
    BACKGROUND_HEADER, AdminAccess, AdminSessionError, AdminThrottle, UploadThrottle, can_access_admin, clear_login_failures, login_retry_after,
    record_login_failure, revoke_sessions, start_session, validate_session, TooManyAttempts, _hash_key,
)
from .serializers import (
    ARTICLE_EDITABLE, AdminArticleSerializer, AdminCategorySerializer, AdminCommentSerializer, AdminContactSerializer, AdminLogSerializer,
    AdminNewsletterSerializer, AdminThemeSerializer, AdminUserSerializer, MediaSerializer, RevisionSerializer, cover_info, labels_of,
    AdminBookSerializer, ArticleBookItemSerializer, BookLookupSerializer, book_cover,
)

User = get_user_model()


def fold(text):
    """Minúsculas e sem acentos (busca tolerante: “sistematica” encontra “Sistemática”)."""
    return "".join(ch for ch in unicodedata.normalize("NFKD", str(text or "").casefold()) if not unicodedata.combining(ch))


class AdminPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class AdminOptionalPagination(AdminPagination):
    def paginate_queryset(self, queryset, request, view=None):
        if "page" not in request.query_params and "page_size" not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


class AdminMixin:
    authentication_classes = [UserSessionAuthentication]
    permission_classes = [AdminAccess]
    throttle_classes = [AdminThrottle]
    pagination_class = AdminPagination
    perm_model = None
    action_perms = {}


def conflict(code, detail, **extra):
    return Response({"detail": detail, "code": code, **extra}, status=status.HTTP_409_CONFLICT)


def is_background(request):
    return request.META.get(BACKGROUND_HEADER, "").lower() == "background"


# ---------- sessão administrativa e capacidades ----------
MODULES = {
    "articles": "articles.view_article", "categories": "articles.view_category", "themes": "articles.view_theme", "media": "articles.view_mediaasset",
    "comments": "articles.view_comment", "contacts": "articles.view_contactmessage", "newsletter": "articles.view_newslettersubscriber",
    "users": "auth.view_user", "audit": "admin.view_logentry", "search": "articles.change_searchindexrun",
    "home": "articles.view_homesettings", "ads": "articles.view_adplacement", "books": "articles.view_book",
    "people": "articles.view_person", "events": "articles.view_event", "timeline": "articles.view_timelineentry", "glossary": "articles.view_glossaryterm", "documents": "articles.view_historicaldocument", "document_types": "articles.view_documenttype", "periods": "articles.view_historicalperiod", "areas": "articles.view_knowledgearea", "references": "articles.view_academicreference",
}


def capabilities(user):
    perms = sorted(p for p in user.get_all_permissions() if p.split(".")[0] in {"articles", "auth", "admin"})
    return {
        "name": user.first_name, "is_superuser": user.is_superuser, "groups": [g.name for g in user.groups.all()],
        "perms": perms, "modules": {key: user.has_perm(perm) for key, perm in MODULES.items()},
    }


def session_info(session):
    from django.conf import settings
    now = timezone.now()
    idle_deadline = session.last_activity_at + timedelta(seconds=settings.ADMIN_SESSION_IDLE_TIMEOUT)
    return {
        "expires_at": session.expires_at, "idle_expires_at": min(idle_deadline, session.expires_at),
        "max_seconds": settings.ADMIN_SESSION_MAX_AGE, "idle_seconds": settings.ADMIN_SESSION_IDLE_TIMEOUT,
        "remaining_seconds": max(0, int((min(idle_deadline, session.expires_at) - now).total_seconds())),
    }


class SessionView(APIView):
    """GET: valida a autorização e devolve capacidades. POST: confirma a senha e inicia nova autorização. DELETE: encerra."""

    authentication_classes = [UserSessionAuthentication]
    permission_classes = [IsAuthenticated]
    throttle_classes = [AdminThrottle]

    def _guard(self, request):
        if not can_access_admin(request.user):
            return Response({"detail": "Você não tem acesso administrativo.", "code": "not_admin"}, status=status.HTTP_403_FORBIDDEN)
        return None

    def get(self, request):
        denied = self._guard(request)
        if denied:
            return denied
        session = validate_session(request)
        return Response({**capabilities(request.user), "session": session_info(session)})

    def post(self, request):
        denied = self._guard(request)
        if denied:
            return denied
        email = request.user.email
        wait = login_retry_after(request, email)
        if wait:
            raise TooManyAttempts(wait=wait)
        if not request.user.check_password(str(request.data.get("password", ""))):
            record_login_failure(request, email)
            return Response({"detail": "Senha incorreta.", "code": "bad_password"}, status=status.HTTP_400_BAD_REQUEST)
        clear_login_failures(request, email)
        key = start_session(request, request.user)
        session = validate_session_from_key(request, key)
        return Response({"admin_session": key, **capabilities(request.user), "session": session_info(session)}, status=status.HTTP_201_CREATED)

    def delete(self, request):
        denied = self._guard(request)
        if denied:
            return denied
        session = validate_session(request)
        session.revoked_at = timezone.now()
        session.save(update_fields=["revoked_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


def validate_session_from_key(request, key):
    return AdminSession.objects.get(key_hash=_hash_key(key))


# ---------- painel geral ----------
class DashboardView(AdminMixin, APIView):
    def get(self, request):
        u = request.user
        data = {}
        if u.has_perm("articles.view_article"):
            counts = Article.objects.aggregate(
                total=Count("id"), published=Count("id", filter=Q(status="published")), drafts=Count("id", filter=Q(status__in=["draft", "review"])),
                views=Sum("views"),
            )
            data["articles"] = {"total": counts["total"], "published": counts["published"], "drafts": counts["drafts"], "views": counts["views"] or 0}
            recent = Article.objects.select_related("theme").order_by("-updated_at")[:5]
            data["recent_articles"] = [{"id": a.pk, "title": a.title, "theme": a.theme.name, "status": a.status, "updated_at": a.updated_at, "article_number": a.article_number} for a in recent]
        if u.has_perm("articles.view_category"):
            data["categories"] = Category.objects.count()
        if u.has_perm("articles.view_theme"):
            data["themes"] = Theme.objects.count()
        if u.has_perm("auth.view_user"):
            data["users"] = {"total": User.objects.count(), "active": User.objects.filter(is_active=True).count()}
        if u.has_perm("articles.view_comment"):
            data["comments"] = {"pending": Comment.objects.filter(status="pending").count(), "total": Comment.objects.count()}
        if u.has_perm("articles.view_contactmessage"):
            data["contacts"] = {"total": ContactMessage.objects.count(), "unread": ContactMessage.objects.filter(read=False).count()}
        if u.has_perm("articles.view_newslettersubscriber"):
            data["newsletter"] = NewsletterSubscriber.objects.filter(active=True).count()
        return Response(data)


# ---------- artigos ----------
ARTICLE_LABELS = labels_of(Article, ARTICLE_EDITABLE)


class ArticleViewSet(AdminMixin, viewsets.ModelViewSet):
    perm_model = ("articles", "article")
    serializer_class = AdminArticleSerializer
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["title", "subtitle", "slug", "excerpt", "tags"]
    ordering_fields = ["updated_at", "published_at", "created_at", "title", "article_number", "views"]
    ordering = ["-updated_at"]
    action_perms = {
        "publish": ["articles.publish_article"], "unpublish": ["articles.publish_article"], "preview": [], "next_number": [],
        "revisions": ["articles.view_article"], "restore_revision": ["articles.change_article"],
        "books": ["articles.view_article"],  # escrita (PUT) exige também change_article, verificado na ação
    }

    def get_queryset(self):
        qs = Article.objects.select_related("theme", "theme__category").annotate(comments_total=Count("comments", distinct=True))
        p = self.request.query_params
        if p.get("status") in {"draft", "review", "published"}:
            qs = qs.filter(status=p["status"])
        if p.get("theme", "").isdigit():
            qs = qs.filter(theme_id=p["theme"])
        if p.get("category", "").isdigit():
            qs = qs.filter(theme__category_id=p["category"])
        return qs

    def _snapshot(self, article, request, kind):
        last = article.revisions.first()
        if kind == ArticleRevision.Kind.AUTOSAVE and last and timezone.now() - last.created_at < timedelta(minutes=15):
            return
        ArticleRevision.objects.create(article=article, title=article.title, content=article.content, kind=kind, created_by=request.user)
        stale = list(article.revisions.values_list("id", flat=True)[30:])
        if stale:
            ArticleRevision.objects.filter(id__in=stale).delete()

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ser.validated_data.pop("expected_updated_at", None)
        try:
            article = ser.save()
        except IntegrityError:
            return conflict("number_conflict", "O número do artigo acabou de ser usado. Tente novamente.")
        audit.log_added(request, article, f"Criado como rascunho (artigo nº {article.article_number}).")
        article = self.get_queryset().get(pk=article.pk)
        return Response(self.get_serializer(article).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        ser = self.get_serializer(instance, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        expected = data.pop("expected_updated_at", None)
        if expected and expected != instance.updated_at:
            return conflict("edit_conflict", "Este artigo foi alterado por outra pessoa ou em outra janela. Recarregue para ver a versão mais recente.", current_updated_at=instance.updated_at)
        changed = {k: v for k, v in data.items() if getattr(instance, k, None) != v}
        background = is_background(request)
        if instance.status == Article.Status.PUBLISHED and changed:
            if background:
                return conflict("autosave_not_allowed", "Artigos publicados não são salvos automaticamente.")
            if request.META.get("HTTP_X_CONFIRM_PUBLIC_UPDATE") != "true":
                return conflict("confirmation_required", "Este artigo está publicado. Confirme para atualizar o conteúdo público.")
        if not changed:
            return Response(self.get_serializer(instance).data)
        if "content" in changed or "title" in changed:
            self._snapshot(instance, request, ArticleRevision.Kind.AUTOSAVE if background else ArticleRevision.Kind.MANUAL)
        message = audit.changed_fields_message(instance, changed, ARTICLE_LABELS)
        try:
            article = ser.save()
        except IntegrityError:
            return conflict("number_conflict", "Já existe um artigo com este número neste tema.")
        if not background:
            audit.log_changed(request, article, message)
        article = self.get_queryset().get(pk=article.pk)
        return Response(self.get_serializer(article).data)

    def destroy(self, request, *args, **kwargs):
        article = self.get_object()
        if article.status == Article.Status.PUBLISHED:
            return conflict("unpublish_first", "Despublique o artigo antes de excluí-lo.")
        audit.log_deleted(request, article, f"Excluído (artigo nº {article.article_number}; {article.comments.count()} comentário(s) removido(s)).")
        article.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        article = self.get_object()
        missing = []
        if not article.title.strip():
            missing.append("título")
        if not article.excerpt.strip():
            missing.append("resumo")
        if not plain_text(article.content):
            missing.append("conteúdo")
        if missing:
            return Response({"detail": "Para publicar, preencha: " + ", ".join(missing) + ".", "code": "incomplete", "fields": missing}, status=status.HTTP_400_BAD_REQUEST)
        if article.status != Article.Status.PUBLISHED:
            self._snapshot(article, request, ArticleRevision.Kind.PUBLISH)
            article.status = Article.Status.PUBLISHED
            article.save()
            audit.log_changed(request, article, "Publicado.")
        return Response(self.get_serializer(self.get_queryset().get(pk=article.pk)).data)

    @action(detail=True, methods=["post"])
    def unpublish(self, request, pk=None):
        article = self.get_object()
        if article.status == Article.Status.PUBLISHED:
            article.status = Article.Status.DRAFT
            article.save()
            audit.log_changed(request, article, "Despublicado (voltou para rascunho).")
        return Response(self.get_serializer(self.get_queryset().get(pk=article.pk)).data)

    def _can_write(self, request):
        return request.user.has_perm("articles.add_article") or request.user.has_perm("articles.change_article")

    @action(detail=False, methods=["get"], url_path="next-number")
    def next_number(self, request):
        if not self._can_write(request):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        theme = Theme.objects.filter(pk=request.query_params.get("theme") or 0).first()
        if not theme:
            return Response({"detail": "Tema inexistente."}, status=status.HTTP_404_NOT_FOUND)
        return Response({"next": Article.next_article_number(theme.pk), "category": theme.category.name})

    @action(detail=False, methods=["post"])
    def preview(self, request):
        """Pré-visualização fiel: devolve o mesmo formato da API pública, com o conteúdo sanitizado, sem gravar nada."""
        if not self._can_write(request):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        d = request.data
        theme = Theme.objects.select_related("category").filter(pk=d.get("theme") or 0).first()
        content = sanitize_html(str(d.get("content", "")))
        existing = Article.objects.filter(pk=d.get("id") or 0).first()
        asset = MediaAsset.objects.filter(pk=d.get("cover_asset") or 0).first()
        probe = Article(cover_asset=asset, cover_alt=str(d.get("cover_alt", "")), cover_credit=str(d.get("cover_credit", "")))
        number = d.get("article_number") or (Article.next_article_number(theme.pk) if theme else 1)
        return Response({
            "id": existing.pk if existing else 0, "slug": d.get("slug") or "previa", "title": d.get("title", ""), "subtitle": d.get("subtitle", ""),
            "excerpt": d.get("excerpt", ""), "content": content, "author": d.get("author") or "W. Martins", "article_number": number,
            "theme": {"id": theme.pk, "name": theme.name, "slug": theme.slug, "category": {"name": theme.category.name, "slug": theme.category.slug}} if theme else None,
            "references": d.get("references", ""), "youtube_url": d.get("youtube_url", ""), "seo_title": d.get("seo_title", ""), "seo_description": d.get("seo_description", ""),
            "reading_time": max(1, round(len(plain_text(content).split()) / 220)), "views": existing.views if existing else 0,
            "published_at": (existing.published_at if existing and existing.published_at else timezone.now()), "updated_at": timezone.now(),
            "allow_comments": False, "tags_list": [t.strip() for t in str(d.get("tags", "")).split(",") if t.strip()],
            "previous_article": None, "next_article": None, "cover_image": cover_info(probe),
            "books": article_books(existing) if existing else [],
            "cited_references": cited_references(content),
        })

    @action(detail=True, methods=["get"])
    def revisions(self, request, pk=None):
        article = self.get_object()
        return Response(RevisionSerializer(article.revisions.select_related("created_by")[:30], many=True).data)

    @action(detail=True, methods=["post"], url_path=r"revisions/(?P<rev_id>\d+)/restore")
    def restore_revision(self, request, pk=None, rev_id=None):
        article = self.get_object()
        revision = article.revisions.filter(pk=rev_id).first()
        if not revision:
            return Response({"detail": "Versão inexistente."}, status=status.HTTP_404_NOT_FOUND)
        if article.status == Article.Status.PUBLISHED and request.META.get("HTTP_X_CONFIRM_PUBLIC_UPDATE") != "true":
            return conflict("confirmation_required", "Este artigo está publicado. Confirme para restaurar a versão no conteúdo público.")
        self._snapshot(article, request, ArticleRevision.Kind.RESTORE)
        article.title, article.content = revision.title, revision.content
        article.save()
        audit.log_changed(request, article, "Restaurou uma versão anterior do conteúdo.")
        return Response(self.get_serializer(self.get_queryset().get(pk=article.pk)).data)


    def _book_links(self, article):
        return [{"id": link.pk, "book": BookLookupSerializer(link.book).data, "note": link.note, "order": link.order}
                for link in article.book_links.select_related("book", "book__cover_asset")]

    @action(detail=True, methods=["get", "put"])
    def books(self, request, pk=None):
        """Bibliografia recomendada do artigo. PUT substitui a lista inteira, na ordem enviada: [{book, note}]."""
        article = self.get_object()
        if request.method == "GET":
            return Response(self._book_links(article))
        if not request.user.has_perm("articles.change_article"):
            return Response({"detail": "Você não tem permissão para alterar este artigo."}, status=status.HTTP_403_FORBIDDEN)
        items = request.data.get("items") if isinstance(request.data, dict) else request.data
        ser = ArticleBookItemSerializer(data=items if isinstance(items, list) else [], many=True)
        ser.is_valid(raise_exception=True)
        seen, rows = set(), []
        for item in ser.validated_data:
            if item["book"].pk in seen:
                continue  # o mesmo livro só uma vez por artigo
            seen.add(item["book"].pk)
            rows.append((item["book"], item.get("note", "").strip()))
        current = [(link.book_id, link.note) for link in article.book_links.all()]
        wanted = [(book.pk, note) for book, note in rows]
        if current == wanted:
            return Response(self._book_links(article))
        if article.status == Article.Status.PUBLISHED and request.META.get("HTTP_X_CONFIRM_PUBLIC_UPDATE") != "true":
            return conflict("confirmation_required", "Este artigo está publicado. Confirme para atualizar a bibliografia pública.")
        with transaction.atomic():
            article.book_links.all().delete()
            ArticleBook.objects.bulk_create([ArticleBook(article=article, book=book, note=note, order=index) for index, (book, note) in enumerate(rows)])
            refresh_owner(article)  # pesquisa integrada: bulk_create não emite sinais
            audit.log_changed(request, article, f"Alterou a bibliografia recomendada ({len(rows)} livro(s)).")
        return Response(self._book_links(article))


# ---------- bibliografia (livros) ----------
class BookViewSet(AdminMixin, viewsets.ModelViewSet):
    perm_model = ("articles", "book")
    serializer_class = AdminBookSerializer
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["title", "subtitle", "author", "publisher", "isbn"]
    ordering_fields = ["title", "author", "updated_at", "created_at", "year"]
    ordering = ["title"]
    action_perms = {"lookup": []}  # quem edita artigos pesquisa livros para associar (verificado na ação)

    def get_queryset(self):
        qs = Book.objects.select_related("cover_asset").annotate(article_count=Count("article_links", distinct=True))
        active = self.request.query_params.get("active")
        if active in {"true", "false"}:
            qs = qs.filter(active=active == "true")
        return qs

    def perform_create(self, serializer):
        audit.log_added(self.request, serializer.save())

    def perform_update(self, serializer):
        names = ", ".join(sorted(serializer.validated_data.keys()))
        audit.log_changed(self.request, serializer.save(), f"Alterou: {names}.")

    def destroy(self, request, *args, **kwargs):
        book = self.get_object()
        try:
            with transaction.atomic():
                audit.log_deleted(request, book)
                book.delete()
        except ProtectedError:
            return conflict("protected", f"Este livro está em {book.article_links.count()} artigo(s) e não pode ser excluído. Desative-o ou remova-o dos artigos antes.")
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"])
    def lookup(self, request):
        """Busca rápida por título ou autor (sem acentos e maiúsculas), para o “+ adicionar referência” do editor de artigos."""
        user = request.user
        if not (user.has_perm("articles.view_book") or user.has_perm("articles.change_article") or user.has_perm("articles.add_article") or user.has_perm("articles.change_person") or user.has_perm("articles.add_person") or user.has_perm("articles.change_event") or user.has_perm("articles.add_event")):
            return Response({"detail": "Sem permissão."}, status=status.HTTP_403_FORBIDDEN)
        term = " ".join(str(request.query_params.get("q", "")).split())[:80]
        words = fold(term).split()
        # Catálogo editorial (centenas de títulos): filtragem em memória sobre campos curtos, independente do banco.
        candidates = Book.objects.only("id", "title", "subtitle", "author").order_by("-active", "title", "id")
        ids = [b.pk for b in candidates if all(w in fold(f"{b.title} {b.subtitle} {b.author}") for w in words)][:20]
        found = {b.pk: b for b in Book.objects.select_related("cover_asset").filter(pk__in=ids)}
        return Response(BookLookupSerializer([found[i] for i in ids if i in found], many=True).data)


# ---------- categorias e temas ----------
class TaxonomyMixin(AdminMixin):
    filter_backends = [SearchFilter, StableOrderingFilter]
    protected_message = ""

    def perform_create(self, serializer):
        obj = serializer.save()
        audit.log_added(self.request, obj)

    def perform_update(self, serializer):
        names = ", ".join(sorted(serializer.validated_data.keys()))
        obj = serializer.save()
        audit.log_changed(self.request, obj, f"Alterou: {names}.")

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        try:
            with transaction.atomic():  # se houver vínculo protegido, o registro de histórico também é desfeito
                audit.log_deleted(request, obj)
                obj.delete()
        except ProtectedError:
            return conflict("protected", self.protected_message(obj))
        return Response(status=status.HTTP_204_NO_CONTENT)


class CategoryViewSet(TaxonomyMixin, viewsets.ModelViewSet):
    perm_model = ("articles", "category")
    serializer_class = AdminCategorySerializer
    search_fields = ["name", "slug", "description"]
    ordering_fields = ["order", "name"]
    pagination_class = AdminOptionalPagination  # seletores recebem a lista completa; a listagem pede ?page

    def get_queryset(self):
        return Category.objects.annotate(theme_count=Count("themes", distinct=True), article_count=Count("themes__articles", distinct=True))

    def protected_message(self, obj):
        return f"Esta categoria possui {obj.themes.count()} tema(s) e não pode ser excluída. Mova ou exclua os temas antes."


class ThemeViewSet(TaxonomyMixin, viewsets.ModelViewSet):
    perm_model = ("articles", "theme")
    serializer_class = AdminThemeSerializer
    search_fields = ["name", "slug", "category__name"]
    ordering_fields = ["name"]

    def get_queryset(self):
        qs = Theme.objects.select_related("category").annotate(article_count=Count("articles", distinct=True))
        if self.request.query_params.get("category", "").isdigit():
            qs = qs.filter(category_id=self.request.query_params["category"])
        return qs

    def protected_message(self, obj):
        return f"Este tema possui {obj.articles.count()} artigo(s) e não pode ser excluído. Mova ou exclua os artigos antes."


# ---------- mídia ----------
class MediaViewSet(AdminMixin, viewsets.ModelViewSet):
    perm_model = ("articles", "mediaasset")
    serializer_class = MediaSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["original_name", "alt_text", "caption", "credit"]
    ordering_fields = ["created_at", "size_bytes"]
    queryset = MediaAsset.objects.select_related("uploaded_by")
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    class _Pagination(AdminPagination):
        page_size = 24

    pagination_class = _Pagination

    def get_throttles(self):
        return [UploadThrottle()] if self.action == "create" else super().get_throttles()

    def get_queryset(self):
        qs = super().get_queryset()
        # Peças publicitárias animadas não aparecem na biblioteca editorial (artigos, capas); o painel de publicidade as pede com ?ads=1.
        if self.action == "list" and self.request.query_params.get("ads") != "1":
            qs = qs.filter(animated=False)
        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["with_usage"] = self.action in {"retrieve", "partial_update"}
        return context

    def create(self, request, *args, **kwargs):
        upload = request.FILES.get("file")
        if not upload:
            return Response({"detail": "Selecione uma imagem para enviar."}, status=status.HTTP_400_BAD_REQUEST)
        post = request.data
        try:
            asset, created = create_asset(upload, request.user, alt=post.get("alt_text", ""), caption=post.get("caption", ""), credit=post.get("credit", ""), source_url=post.get("source_url", ""))
        except ImageRejected as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if created:
            audit.log_added(request, asset, f"Imagem enviada ({asset.width}×{asset.height}, {asset.size_bytes // 1024} KB, WebP).")
        data = MediaSerializer(asset, context=self.get_serializer_context()).data
        return Response({**data, "duplicate": not created}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def perform_update(self, serializer):
        obj = serializer.save()
        audit.log_changed(self.request, obj, "Atualizou os metadados da imagem.")

    def destroy(self, request, *args, **kwargs):
        asset = self.get_object()
        used = media_usage(asset)
        if any(used.values()):
            return conflict("in_use", "A imagem está em uso e não pode ser excluída. Remova-a das capas e dos textos antes.", usage=used)
        audit.log_deleted(request, asset)
        delete_files(asset)
        asset.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------- comunidade ----------
class CommentViewSet(AdminMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    perm_model = ("articles", "comment")
    serializer_class = AdminCommentSerializer
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["content", "user__first_name", "article__title"]
    ordering_fields = ["created_at"]
    ordering = ["-created_at"]
    action_perms = {"approve": ["articles.change_comment"], "reject": ["articles.change_comment"]}

    def get_queryset(self):
        qs = Comment.objects.select_related("user", "article")
        if self.request.query_params.get("status") in {"pending", "approved", "rejected"}:
            qs = qs.filter(status=self.request.query_params["status"])
        return qs

    def _set(self, request, new_status, text):
        comment = self.get_object()
        comment.status = new_status
        comment.save(update_fields=["status", "updated_at"])
        audit.log_changed(request, comment, text)
        return Response(self.get_serializer(comment).data)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._set(request, Comment.Status.APPROVED, "Comentário aprovado.")

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._set(request, Comment.Status.REJECTED, "Comentário rejeitado.")

    def destroy(self, request, *args, **kwargs):
        comment = self.get_object()
        audit.log_deleted(request, comment)
        comment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ContactViewSet(AdminMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    perm_model = ("articles", "contactmessage")
    serializer_class = AdminContactSerializer
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["name", "email", "subject", "message"]
    ordering = ["-created_at"]
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = ContactMessage.objects.all()
        if self.request.query_params.get("read") in {"true", "false"}:
            qs = qs.filter(read=self.request.query_params["read"] == "true")
        return qs

    def perform_update(self, serializer):
        obj = serializer.save()
        audit.log_changed(self.request, obj, "Marcada como lida." if obj.read else "Marcada como não lida.")

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        audit.log_deleted(request, obj)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _csv_cell(value):
    text = str(value)
    return "'" + text if text[:1] in {"=", "+", "-", "@", "\t", "\r"} else text  # evita injeção de fórmulas em planilhas


class NewsletterViewSet(AdminMixin, mixins.ListModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    perm_model = ("articles", "newslettersubscriber")
    serializer_class = AdminNewsletterSerializer
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["email"]
    ordering = ["-created_at"]
    http_method_names = ["get", "patch", "delete", "head", "options"]
    action_perms = {"export": ["articles.view_newslettersubscriber"]}

    def get_queryset(self):
        qs = NewsletterSubscriber.objects.all()
        if self.request.query_params.get("active") in {"true", "false"}:
            qs = qs.filter(active=self.request.query_params["active"] == "true")
        return qs

    def perform_update(self, serializer):
        obj = serializer.save()
        audit.log_changed(self.request, obj, "Inscrição ativada." if obj.active else "Inscrição desativada.")

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        audit.log_deleted(request, obj)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"])
    def export(self, request):
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(["e-mail", "ativo", "consentimento", "inscrito_em"])
        for s in NewsletterSubscriber.objects.order_by("created_at"):
            writer.writerow([_csv_cell(s.email), "sim" if s.active else "não", "sim" if s.consent else "não", s.created_at.isoformat()])
        first = NewsletterSubscriber.objects.first()
        if first:
            audit.log_changed(request, first, "Exportou a lista de inscritos (CSV).")
        response = HttpResponse(buffer.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="newsletter.csv"'
        return response


class UserViewSet(AdminMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    perm_model = ("auth", "user")
    serializer_class = AdminUserSerializer
    filter_backends = [SearchFilter, StableOrderingFilter]
    search_fields = ["first_name", "email"]
    ordering = ["-date_joined"]
    http_method_names = ["get", "patch", "head", "options"]
    action_perms = {"groups": ["auth.view_user"]}

    def get_queryset(self):
        qs = User.objects.prefetch_related("groups")
        p = self.request.query_params
        if p.get("active") in {"true", "false"}:
            qs = qs.filter(is_active=p["active"] == "true")
        if p.get("staff") in {"true", "false"}:
            qs = qs.filter(is_staff=p["staff"] == "true")
        return qs

    @action(detail=False, methods=["get"])
    def groups(self, request):
        return Response(list(Group.objects.order_by("name").values("id", "name")))

    def partial_update(self, request, *args, **kwargs):
        target, me, data = self.get_object(), request.user, request.data
        touching_access = any(k in data for k in ("is_staff", "groups"))
        if touching_access and not me.is_superuser:
            return Response({"detail": "Somente superusuários alteram perfis de acesso.", "code": "forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if target.pk == me.pk and (touching_access or "is_active" in data):
            return Response({"detail": "Você não pode alterar o seu próprio acesso.", "code": "self_change"}, status=status.HTTP_403_FORBIDDEN)
        if target.is_superuser and not me.is_superuser:
            return Response({"detail": "Somente superusuários alteram outros superusuários.", "code": "forbidden"}, status=status.HTTP_403_FORBIDDEN)
        if data.get("is_active") in (False, "false", "False", 0) and target.is_superuser and User.objects.filter(is_superuser=True, is_active=True).exclude(pk=target.pk).count() == 0:
            return conflict("last_superuser", "Não é possível desativar o último superusuário ativo.")
        ser = self.get_serializer(target, data={k: data[k] for k in ("is_active", "is_staff", "groups") if k in data}, partial=True)
        ser.is_valid(raise_exception=True)
        user = ser.save()
        if not user.is_active or not user.is_staff:
            revoke_sessions(user)
        audit.log_changed(request, user, "Alterou: " + ", ".join(sorted(ser.validated_data.keys())) + ".")
        return Response(self.get_serializer(user).data)


class AuditViewSet(AdminMixin, viewsets.ReadOnlyModelViewSet):
    perm_model = ("admin", "logentry")
    serializer_class = AdminLogSerializer
    filter_backends = [SearchFilter]
    search_fields = ["object_repr", "change_message"]

    class _Pagination(AdminPagination):
        page_size = 30

    pagination_class = _Pagination

    def get_queryset(self):
        qs = LogEntry.objects.select_related("user", "content_type").order_by("-action_time", "-id")
        p = self.request.query_params
        if p.get("action") in {"1", "2", "3"}:
            qs = qs.filter(action_flag=int(p["action"]))
        if p.get("user", "").isdigit():
            qs = qs.filter(user_id=p["user"])
        if p.get("model"):
            qs = qs.filter(content_type__model=p["model"])
        return qs


class ProfileView(AdminMixin, APIView):
    def get(self, request):
        return Response({**capabilities(request.user), "email": request.user.email})

    def patch(self, request):
        name = str(request.data.get("name", "")).strip()
        if not name or len(name) > 150:
            return Response({"detail": "Informe um nome público de até 150 caracteres.", "fields": ["name"]}, status=status.HTTP_400_BAD_REQUEST)
        request.user.first_name = name
        request.user.save(update_fields=["first_name"])
        audit.log_changed(request, request.user, "Atualizou o próprio nome público.")
        return Response(capabilities(request.user))

    def post(self, request):
        revoked = revoke_sessions(request.user, except_pk=request.admin_session.pk)
        return Response({"revoked": revoked})


# ---------- página inicial e publicidade ----------
class HomeSettingsSerializer(serializers.ModelSerializer):
    featured_article = serializers.PrimaryKeyRelatedField(queryset=Article.objects.all(), allow_null=True, required=False)
    featured_detail = serializers.SerializerMethodField()

    class Meta:
        model = HomeSettings
        fields = ("featured_article", "featured_detail", "updated_at")
        read_only_fields = ("updated_at",)

    def get_featured_detail(self, obj):
        a = obj.featured_article
        return {"id": a.pk, "title": a.title, "status": a.status, "theme": a.theme.name, "article_number": a.article_number} if a else None

    def validate_featured_article(self, value):
        if value and value.status != Article.Status.PUBLISHED:
            raise serializers.ValidationError("Escolha um artigo publicado.")
        return value


class HomeSettingsView(AdminMixin, APIView):
    perm_model = ("articles", "homesettings")

    def get(self, request):
        return Response(HomeSettingsSerializer(HomeSettings.load()).data)

    def patch(self, request):
        obj = HomeSettings.load()
        ser = HomeSettingsSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        audit.log_changed(request, obj, "Alterou a publicação em destaque da página inicial.")
        return Response(HomeSettingsSerializer(obj).data)


# Formatos aceitos no painel: os do modelo + 120 × 240 (laterais curtas) e personalizado (publicidade direta, fora do padrão AdSense).
AD_FORMATS = list(AdPlacement.Format.choices) + [("120x240", "120 × 240"), ("custom", "Personalizado (publicidade direta)")]
VERTICAL_FORMATS = {"120x240", "160x600", "300x600"}
RAIL_FORMATS = {"120x240", "160x600", "300x250", "300x600", "responsive", "custom"}
FIXED_SIZES = {key: tuple(int(n) for n in key.split("x")) for key, _ in AD_FORMATS if "x" in key and key[0].isdigit()}


def is_rail_key(key):
    return key.startswith("global-") or "-rail-" in key


class AdPlacementSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdPlacement
        fields = ("id", "key", "label", "location", "section", "active", "format", "width", "desktop_size", "mobile_size", "min_height_desktop", "min_height_tablet", "min_height_mobile", "show_desktop", "show_tablet", "show_mobile", "min_viewport", "pages", "priority", "min_content", "composition", "order", "updated_at")
        read_only_fields = ("id", "key", "location", "order", "updated_at")
        extra_kwargs = {"min_height_desktop": {"min_value": 50, "max_value": 600}, "min_height_mobile": {"min_value": 50, "max_value": 600},
                        "min_height_tablet": {"min_value": 50, "max_value": 600}, "width": {"min_value": 120, "max_value": 970},
                        "min_viewport": {"min_value": 0, "max_value": 3840}, "priority": {"min_value": 1, "max_value": 100}, "min_content": {"min_value": 0, "max_value": 20000}}

    format = serializers.ChoiceField(choices=AD_FORMATS)

    def validate_pages(self, value):
        from ..views import GLOBAL_AD_PAGES
        if not isinstance(value, list) or any(page not in GLOBAL_AD_PAGES for page in value):
            raise serializers.ValidationError(f"Use somente: {', '.join(sorted(GLOBAL_AD_PAGES))}.")
        return sorted(set(value))

    def validate(self, attrs):
        inst = self.instance
        get = lambda name: attrs.get(name, getattr(inst, name, None))
        key = inst.key if inst else ""
        fmt, width, height = get("format"), get("width"), get("min_height_desktop")
        if not (get("show_desktop") or get("show_tablet") or get("show_mobile")):
            raise serializers.ValidationError({"show_desktop": "Selecione ao menos um dispositivo."})
        if attrs.get("pages") and not key.startswith("global-"):
            raise serializers.ValidationError({"pages": "Páginas autorizadas valem apenas para as laterais globais."})
        if is_rail_key(key):
            # Laterais (globais ou por seção): formatos compatíveis com a margem; a verificação de margem real continua no site.
            if fmt not in RAIL_FORMATS:
                raise serializers.ValidationError({"format": "Nas laterais use 120 × 240, 160 × 600, 300 × 250, 300 × 600, responsivo ou personalizado."})
            if not width or not 120 <= width <= 300:
                raise serializers.ValidationError({"width": "Nas laterais, a largura deve ficar entre 120 e 300 px."})
        elif fmt in VERTICAL_FORMATS:
            raise serializers.ValidationError({"format": "Formatos verticais são exclusivos das laterais."})
        fixed = FIXED_SIZES.get(fmt)
        if fixed:  # formato padronizado: sem distorção (largura vazia = fluida até o formato, nas faixas horizontais)
            if (width and width != fixed[0]) or (is_rail_key(key) and width != fixed[0]):
                raise serializers.ValidationError({"width": f"O formato {fmt.replace('x', ' × ')} exige largura de {fixed[0]} px{'' if is_rail_key(key) else ' (ou vazia)'}."})
            if height != fixed[1]:
                raise serializers.ValidationError({"min_height_desktop": f"O formato {fmt.replace('x', ' × ')} exige altura de {fixed[1]} px no computador."})
        if fmt == "custom" and not width:
            raise serializers.ValidationError({"width": "Publicidade direta personalizada exige largura definida."})
        # Coerência entre formato e alturas por dispositivo: só ao alterar formato/dimensões (registros antigos continuam editáveis, p.ex. ativar/desativar).
        if {"format", "width", "min_height_desktop", "min_height_tablet", "min_height_mobile"} & set(attrs) and not is_rail_key(key):
            problems = ad_rules.check_reserved_heights(fmt, get("min_height_tablet"), get("min_height_mobile"))
            if problems:
                raise serializers.ValidationError(problems)
        if "composition" in attrs or ({"format"} & set(attrs) and get("composition")):
            try:
                attrs["composition"] = ad_rules.clean_composition(get("composition"), fmt, is_rail_key(key))
            except ValueError as error:
                raise serializers.ValidationError({"composition": str(error)})
        return attrs


class AdPlacementViewSet(AdminMixin, mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    perm_model = ("articles", "adplacement")
    serializer_class = AdPlacementSerializer
    pagination_class = None
    queryset = AdPlacement.objects.all()
    http_method_names = ["get", "patch", "head", "options"]

    def perform_update(self, serializer):
        obj = serializer.save()
        fields = ", ".join(sorted(serializer.validated_data)) or "nenhum campo"
        audit.log_changed(self.request, obj, f"Espaço publicitário {'ativo' if obj.active else 'desativado'}; campos alterados: {fields}.")
