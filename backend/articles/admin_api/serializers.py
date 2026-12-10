from django.conf import settings
from django.contrib.admin.models import LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.storage import default_storage
from django.utils.text import slugify
from rest_framework import serializers

from ..models import Article, ArticleBook, ArticleRevision, Book, Category, Comment, ContactMessage, MediaAsset, NewsletterSubscriber, Theme
from .sanitizer import sanitize_html

User = get_user_model()


# ---------- utilidades ----------
def media_url(name):
    return default_storage.url(name) if name else ""


def srcset_for(asset):
    return ", ".join(f"{media_url(path)} {width}w" for width, path in sorted(asset.variants.items(), key=lambda i: int(i[0])))


def cover_info(obj):
    """Capa de artigo ou tema: asset da biblioteca ou arquivo legado."""
    asset = obj.cover_asset
    if asset:
        return {"id": asset.pk, "url": media_url(asset.file.name), "srcset": srcset_for(asset), "width": asset.width, "height": asset.height, "alt": obj.cover_alt or asset.alt_text, "credit": obj.cover_credit or asset.credit}
    if obj.cover:
        return {"id": None, "url": obj.cover.url, "srcset": "", "width": None, "height": None, "alt": obj.cover_alt, "credit": obj.cover_credit}
    return None


def unique_slug(model, base, exclude_pk=None, max_length=50):
    base = (slugify(base) or "item")[:max_length]
    slug, n = base, 2
    while model.objects.filter(slug=slug).exclude(pk=exclude_pk).exists():
        suffix = f"-{n}"
        slug, n = base[: max_length - len(suffix)] + suffix, n + 1
    return slug


def labels_of(model, names):
    return {n: str(model._meta.get_field(n).verbose_name) for n in names}


# ---------- taxonomia ----------
class AdminCategorySerializer(serializers.ModelSerializer):
    theme_count = serializers.IntegerField(read_only=True)
    article_count = serializers.IntegerField(read_only=True)
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=50)

    class Meta:
        model = Category
        fields = ("id", "name", "slug", "description", "icon", "order", "theme_count", "article_count")

    def validate(self, attrs):
        if not attrs.get("slug") and not (self.instance and self.instance.slug):
            attrs["slug"] = unique_slug(Category, attrs.get("name", ""))
        elif "slug" in attrs and not attrs["slug"]:
            attrs.pop("slug")
        return attrs


class AdminThemeSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=50)
    category_name = serializers.CharField(source="category.name", read_only=True)
    article_count = serializers.IntegerField(read_only=True)
    cover_asset = serializers.PrimaryKeyRelatedField(queryset=MediaAsset.objects.all(), required=False, allow_null=True)
    cover = serializers.SerializerMethodField()

    class Meta:
        model = Theme
        fields = ("id", "category", "category_name", "name", "slug", "description", "featured", "youtube_playlist_url", "cover_asset", "cover_alt", "cover_credit", "cover", "article_count")

    def get_cover(self, obj):
        return cover_info(obj)

    def validate(self, attrs):
        if not attrs.get("slug") and not (self.instance and self.instance.slug):
            attrs["slug"] = unique_slug(Theme, attrs.get("name", ""))
        elif "slug" in attrs and not attrs["slug"]:
            attrs.pop("slug")
        return attrs


# ---------- mídia ----------
class MediaSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    srcset = serializers.SerializerMethodField()
    uploaded_by_name = serializers.SerializerMethodField()
    usage = serializers.SerializerMethodField()
    poster = serializers.SerializerMethodField()

    class Meta:
        model = MediaAsset
        fields = ("id", "url", "srcset", "width", "height", "size_bytes", "original_name", "alt_text", "caption", "credit", "source_url", "created_at", "uploaded_by_name", "usage", "animated", "poster", "frames", "duration_ms")
        read_only_fields = ("width", "height", "size_bytes", "original_name", "created_at")

    def get_url(self, obj):
        return media_url(obj.file.name)

    def get_srcset(self, obj):
        return srcset_for(obj)

    def get_poster(self, obj):
        return media_url(obj.poster) if obj.animated and obj.poster else ""

    def get_uploaded_by_name(self, obj):
        return obj.uploaded_by.first_name if obj.uploaded_by_id else ""

    def get_usage(self, obj):
        if not self.context.get("with_usage"):
            return None
        from .images import usage
        return usage(obj)


# ---------- artigos ----------
ARTICLE_EDITABLE = (
    "theme", "article_number", "title", "slug", "subtitle", "excerpt", "content", "cover_asset", "cover_alt", "cover_credit", "author",
    "featured", "allow_comments", "seo_title", "seo_description", "canonical_url", "tags", "youtube_url", "video_duration",
    "youtube_season", "youtube_episode", "references",
)


class AdminArticleSerializer(serializers.ModelSerializer):
    theme = serializers.PrimaryKeyRelatedField(queryset=Theme.objects.select_related("category"))
    theme_detail = serializers.SerializerMethodField()
    article_number = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=240)
    content = serializers.CharField(required=False, allow_blank=True)
    excerpt = serializers.CharField(required=False, allow_blank=True, max_length=500)
    cover_asset = serializers.PrimaryKeyRelatedField(queryset=MediaAsset.objects.all(), required=False, allow_null=True)
    cover = serializers.SerializerMethodField()
    youtube_season = serializers.IntegerField(min_value=1, max_value=32767, required=False, allow_null=True)
    youtube_episode = serializers.IntegerField(min_value=1, max_value=32767, required=False, allow_null=True)
    expected_updated_at = serializers.DateTimeField(write_only=True, required=False)
    comments_count = serializers.SerializerMethodField()
    public_url = serializers.SerializerMethodField()

    class Meta:
        model = Article
        fields = ARTICLE_EDITABLE + ("id", "theme_detail", "cover", "status", "published_at", "updated_at", "created_at", "views", "reading_time", "comments_count", "public_url", "expected_updated_at")
        read_only_fields = ("status", "published_at", "updated_at", "created_at", "views", "reading_time")
        validators = []  # a unicidade (tema, número) é validada em validate(), com mensagem em português, e pelo banco

    def get_theme_detail(self, obj):
        t = obj.theme
        return {"id": t.pk, "name": t.name, "slug": t.slug, "category": {"id": t.category_id, "name": t.category.name, "slug": t.category.slug}}

    def get_cover(self, obj):
        return cover_info(obj)

    def get_comments_count(self, obj):
        return getattr(obj, "comments_total", None) if hasattr(obj, "comments_total") else obj.comments.count()

    def get_public_url(self, obj):
        return f"/artigos/{obj.slug}" if obj.status == Article.Status.PUBLISHED else None

    def validate_content(self, value):
        return sanitize_html(value)

    def validate(self, attrs):
        instance = self.instance
        theme = attrs.get("theme", instance.theme if instance else None)
        number = attrs.get("article_number", instance.article_number if instance else None)
        if "slug" in attrs and not attrs["slug"]:
            attrs.pop("slug")
        if not instance and not attrs.get("slug"):
            attrs["slug"] = unique_slug(Article, attrs.get("title", ""), max_length=240)
        slug = attrs.get("slug")
        if slug and Article.objects.filter(slug=slug).exclude(pk=instance.pk if instance else None).exists():
            raise serializers.ValidationError({"slug": "Já existe um artigo com este endereço (slug)."})
        if theme and number:
            clash = Article.objects.filter(theme=theme, article_number=number).exclude(pk=instance.pk if instance else None).exists()
            if clash:
                raise serializers.ValidationError({"article_number": f"Já existe o artigo nº {number} no tema “{theme.name}”. Próximo número disponível: {Article.next_article_number(theme.pk)}."})
        if "article_number" in attrs and attrs["article_number"] is None and instance:
            attrs.pop("article_number")  # em artigos existentes o número nunca fica em branco
        return attrs


class RevisionSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ArticleRevision
        fields = ("id", "title", "kind", "created_at", "created_by_name")

    def get_created_by_name(self, obj):
        return obj.created_by.first_name if obj.created_by_id else ""


# ---------- comunidade ----------
class AdminCommentSerializer(serializers.ModelSerializer):
    article = serializers.SerializerMethodField()
    author = serializers.SerializerMethodField()

    def get_author(self, obj):
        from ..serializers import public_name
        return public_name(obj.user)

    class Meta:
        model = Comment
        fields = ("id", "article", "author", "content", "status", "parent", "created_at")

    def get_article(self, obj):
        return {"id": obj.article_id, "title": obj.article.title, "slug": obj.article.slug}


class AdminContactSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactMessage
        fields = ("id", "name", "email", "subject", "message", "read", "created_at")
        read_only_fields = ("name", "email", "subject", "message", "created_at")


class AdminNewsletterSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsletterSubscriber
        fields = ("id", "email", "consent", "active", "created_at")
        read_only_fields = ("email", "consent", "created_at")


class AdminUserSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="first_name", read_only=True)
    group_names = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "name", "email", "is_active", "is_staff", "is_superuser", "groups", "group_names", "date_joined", "last_login")
        read_only_fields = ("is_superuser", "date_joined", "last_login")

    def get_group_names(self, obj):
        return [g.name for g in obj.groups.all()]


class AdminLogSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    model = serializers.SerializerMethodField()
    action = serializers.SerializerMethodField()
    message = serializers.SerializerMethodField()

    class Meta:
        model = LogEntry
        fields = ("id", "action_time", "user", "model", "object_repr", "action", "message")

    def get_user(self, obj):
        return obj.user.first_name or obj.user.get_username()

    def get_model(self, obj):
        return str(obj.content_type.model_class()._meta.verbose_name_plural) if obj.content_type and obj.content_type.model_class() else ""

    def get_action(self, obj):
        return {1: "Criação", 2: "Alteração", 3: "Exclusão"}.get(obj.action_flag, "")

    def get_message(self, obj):
        return obj.get_change_message()


def group_choices():
    return list(Group.objects.order_by("name").values("id", "name"))


# ---------- bibliografia ----------
def book_cover(book):
    """Capa do livro (biblioteca de mídia, com variantes WebP) ou None."""
    asset = book.cover_asset
    if not asset:
        return None
    return {"id": asset.pk, "url": media_url(asset.file.name), "srcset": srcset_for(asset), "width": asset.width, "height": asset.height, "alt": book.cover_alt or asset.alt_text or f"Capa do livro {book.title}"}


def safe_affiliate_url(value):
    value = (value or "").strip()
    if not value.lower().startswith(("https://", "http://")):
        raise serializers.ValidationError("Informe um endereço completo, começando com https://.")
    return value


class AdminBookSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=240)
    cover_asset = serializers.PrimaryKeyRelatedField(queryset=MediaAsset.objects.all(), required=False, allow_null=True)
    cover = serializers.SerializerMethodField()
    rating = serializers.DecimalField(max_digits=2, decimal_places=1, min_value=0, max_value=5, required=False, allow_null=True)
    year = serializers.IntegerField(min_value=1, max_value=2100, required=False, allow_null=True)
    article_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Book
        fields = ("id", "title", "subtitle", "author", "slug", "short_description", "description", "cover_asset", "cover_alt", "cover", "affiliate_url",
                  "publisher", "year", "isbn", "rating", "rating_count", "featured", "active", "article_count", "created_at", "updated_at")
        read_only_fields = ("created_at", "updated_at")

    def get_cover(self, obj):
        return book_cover(obj)

    def validate_affiliate_url(self, value):
        return safe_affiliate_url(value)

    def validate_isbn(self, value):
        cleaned = "".join(ch for ch in (value or "") if ch.isalnum()).upper()
        if cleaned and (len(cleaned) not in (10, 13) or not cleaned[:-1].isdigit()):
            raise serializers.ValidationError("ISBN inválido: use 10 ou 13 dígitos (hífens são opcionais).")
        return value.strip()

    def validate(self, attrs):
        if "slug" in attrs and not attrs["slug"]:
            attrs.pop("slug")
        if not attrs.get("slug") and not (self.instance and self.instance.slug):
            attrs["slug"] = unique_slug(Book, f"{attrs.get('title', '')} {attrs.get('author', '')}", max_length=240)
        slug = attrs.get("slug")
        if slug and Book.objects.filter(slug=slug).exclude(pk=self.instance.pk if self.instance else None).exists():
            raise serializers.ValidationError({"slug": "Já existe um livro com este endereço (slug)."})
        if attrs.get("rating_count") and attrs.get("rating", getattr(self.instance, "rating", None)) is None:
            raise serializers.ValidationError({"rating": "Informe a avaliação ou deixe a quantidade de avaliações em branco."})
        return attrs


class BookLookupSerializer(serializers.ModelSerializer):
    """Resultado da busca no editor de artigos (leve)."""
    cover = serializers.SerializerMethodField()

    class Meta:
        model = Book
        fields = ("id", "title", "subtitle", "author", "year", "publisher", "active", "cover")

    def get_cover(self, obj):
        return book_cover(obj)


class ArticleBookItemSerializer(serializers.Serializer):
    book = serializers.PrimaryKeyRelatedField(queryset=Book.objects.all())
    note = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
