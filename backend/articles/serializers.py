from rest_framework import serializers
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from .admin_api.sanitizer import sanitize_html
from .admin_api.security import can_access_admin
from .admin_api.serializers import book_cover, cover_info
from .citations import cited_references
from .models import AdPlacement, ArticleBook, Book, SavedArticle, Article, Category, Comment, ContactMessage, NewsletterSubscriber, Theme

User = get_user_model()


class CategorySerializer(serializers.ModelSerializer):
    article_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Category
        fields = ("id", "name", "slug", "description", "icon", "order", "article_count")


class ThemeSerializer(serializers.ModelSerializer):
    category = CategorySerializer(read_only=True)
    article_count = serializers.IntegerField(read_only=True)

    cover_image = serializers.SerializerMethodField()

    class Meta:
        model = Theme
        fields = ("id", "name", "slug", "description", "cover", "cover_image", "featured", "category", "article_count", "youtube_playlist_url")

    def get_cover_image(self, obj):
        return cover_info(obj)


class ArticleCompactSerializer(serializers.ModelSerializer):
    """Artigo em módulos editoriais (destaques, carrossel, listas): sem o corpo do texto nem dados administrativos."""
    theme = serializers.SerializerMethodField()
    cover_image = serializers.SerializerMethodField()
    saved = serializers.SerializerMethodField()

    class Meta:
        model = Article
        fields = ("id", "slug", "title", "excerpt", "author", "article_number", "published_at", "reading_time", "views", "theme", "cover_image", "saved")

    def get_theme(self, obj):
        theme = obj.theme
        category = theme.category if theme else None
        return {"name": theme.name, "slug": theme.slug, "category": {"name": category.name, "slug": category.slug} if category else None} if theme else None

    def get_cover_image(self, obj):
        return cover_info(obj)

    def get_saved(self, obj):
        return obj.pk in self.context.get("saved_ids", ())


class ArticleSerializer(serializers.ModelSerializer):
    theme = ThemeSerializer(read_only=True)
    tags_list = serializers.SerializerMethodField()
    previous_article = serializers.SerializerMethodField()
    next_article = serializers.SerializerMethodField()
    cover_image = serializers.SerializerMethodField()

    class Meta:
        model = Article
        fields = "__all__"

    def get_cover_image(self, obj):
        return cover_info(obj)

    def get_tags_list(self, obj):
        return [x.strip() for x in obj.tags.split(",") if x.strip()]

    def _neighbor(self, obj, previous):
        """Artigo publicado vizinho no mesmo tema, respeitando lacunas na numeração."""
        qs = Article.objects.filter(status=Article.Status.PUBLISHED, theme_id=obj.theme_id)
        if previous:
            qs = qs.filter(article_number__lt=obj.article_number).order_by("-article_number")
        else:
            qs = qs.filter(article_number__gt=obj.article_number).order_by("article_number")
        item = qs.only("title", "slug", "article_number").first()
        return {"title": item.title, "slug": item.slug, "article_number": item.article_number} if item else None

    def get_previous_article(self, obj):
        return self._neighbor(obj, True) if self.context.get("neighbors") else None

    def get_next_article(self, obj):
        return self._neighbor(obj, False) if self.context.get("neighbors") else None

    def _study(self, obj):
        """Contexto editorial: posição real na sequência publicada do tema (lacunas na numeração não contam)."""
        published = Article.objects.filter(status=Article.Status.PUBLISHED, theme_id=obj.theme_id)
        total = published.count()
        position = published.filter(article_number__lt=obj.article_number).count() + 1
        before = list(published.filter(article_number__lt=obj.article_number).order_by("-article_number").values("title", "slug", "article_number")[:3])
        after = list(published.filter(article_number__gt=obj.article_number).order_by("article_number").values("title", "slug", "article_number")[:3])
        near = sorted(before + after, key=lambda item: (abs(item["article_number"] - obj.article_number), item["article_number"]))[:3]
        return {"position": position, "total": total, "recommendations": sorted(near, key=lambda item: item["article_number"])}

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["content"] = sanitize_html(data.get("content", ""))  # protege também o conteúdo legado (XSS), sem alterá-lo no banco
        if not self.context.get("neighbors"):  # só no detalhe do artigo
            data.pop("previous_article", None)
            data.pop("next_article", None)
        else:
            data["study"] = self._study(instance)
            data["comments_count"] = instance.comments.filter(status="approved").count()
            request = self.context.get("request")
            user = getattr(request, "user", None)
            data["saved"] = bool(user and user.is_authenticated and SavedArticle.objects.filter(user=user, article=instance).exists())
            data["books"] = article_books(instance)
            data["cited_references"] = cited_references(data["content"])
        return data


class SavedArticleSerializer(serializers.ModelSerializer):
    """Item da biblioteca pessoal: somente dados públicos do artigo (nenhum dado pessoal além do próprio vínculo)."""
    saved_at = serializers.DateTimeField(source="created_at", read_only=True)
    article = serializers.SerializerMethodField()

    class Meta:
        model = SavedArticle
        fields = ("id", "saved_at", "article")

    def get_article(self, obj):
        a = obj.article
        theme, category = a.theme, a.theme.category
        return {
            "title": a.title, "slug": a.slug, "article_number": a.article_number, "excerpt": a.excerpt, "reading_time": a.reading_time,
            "cover_image": cover_info(a),
            "theme": {"name": theme.name, "slug": theme.slug, "category": {"name": category.name, "slug": category.slug}},
        }


class NewsletterSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsletterSubscriber
        fields = ("email", "consent")

    def validate_consent(self, value):
        if not value:
            raise serializers.ValidationError("Aceite a Política de Privacidade.")
        return value


class ContactSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactMessage
        fields = ("name", "email", "subject", "message", "privacy_consent")


class UserSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="first_name")
    can_access_admin = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "name", "email", "can_access_admin")

    def get_can_access_admin(self, obj):
        return can_access_admin(obj)


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8, style={"input_type": "password"})

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Este e-mail já está cadastrado. Se você já confirmou a conta, use a opção Entrar. Caso contrário, utilize o link de ativação enviado no cadastro.")
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        email = validated_data["email"]
        return User.objects.create_user(username=email, email=email, first_name=validated_data["name"].strip(), password=validated_data["password"], is_active=False)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)


def public_name(user):
    """Nome público do autor, sempre derivado do usuário no servidor. Nunca expõe e-mail:
    nome cadastrado -> login que não seja e-mail -> "Leitor" (fallback legítimo)."""
    full = " ".join(p for p in ((user.first_name or "").strip(), (user.last_name or "").strip()) if p)
    if full:
        return full
    login = (user.get_username() or "").strip()
    return login if login and "@" not in login else "Leitor"


class CommentSerializer(serializers.ModelSerializer):
    author = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()
    parent_id = serializers.IntegerField(required=False, allow_null=True, write_only=True)
    replies = serializers.SerializerMethodField()

    class Meta:
        model = Comment
        fields = ("id", "author", "content", "created_at", "is_mine", "parent_id", "replies")
        read_only_fields = ("id", "author", "created_at", "is_mine", "replies")

    def get_author(self, obj):
        return public_name(obj.user)

    def get_is_mine(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and request.user.id == obj.user_id)

    def get_replies(self, obj):
        approved = obj.replies.filter(status=Comment.Status.APPROVED).select_related("user")
        return CommentSerializer(approved, many=True, context=self.context).data


class AdPlacementPublicSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdPlacement
        fields = ("key", "label", "format", "width", "min_height_desktop", "min_height_tablet", "min_height_mobile", "show_desktop", "show_tablet", "show_mobile", "min_viewport", "priority", "min_content")


# ---------- bibliografia recomendada ----------
class BookPublicSerializer(serializers.ModelSerializer):
    """Card do livro no site: somente dados cadastrados (nenhuma métrica inventada)."""
    cover = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()

    class Meta:
        model = Book
        fields = ("id", "slug", "title", "subtitle", "author", "short_description", "description", "cover", "affiliate_url", "publisher", "year", "isbn", "rating", "rating_count", "featured")

    def get_cover(self, obj):
        return book_cover(obj)

    def get_rating(self, obj):
        return float(obj.rating) if obj.rating is not None else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data["rating"] is None:
            data["rating_count"] = None
        articles = getattr(instance, "published_articles", None)
        if articles is not None:
            data["articles"] = [{"title": a.title, "slug": a.slug} for a in articles[:3]]
            data["article_count"] = len(articles)
        return data


def article_books(article):
    """Livros ativos recomendados no artigo, na ordem definida no painel."""
    links = ArticleBook.objects.filter(article=article, book__active=True).select_related("book", "book__cover_asset").order_by("order", "id")
    return [{"note": link.note, **BookPublicSerializer(link.book).data} for link in links]
