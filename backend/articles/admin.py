from django.contrib import admin
from django.http import Http404, JsonResponse
from django.urls import path, reverse
from django.utils.decorators import method_decorator
from django.views.decorators.http import require_GET

from .models import Article, ArticleView, Category, Comment, ContactMessage, NewsletterSubscriber, Theme

admin.site.site_header = "Logos & História — Redação"


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "icon", "order")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Theme)
class ThemeAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "featured")
    list_filter = ("category", "featured")
    search_fields = ("name", "category__name")
    prepopulated_fields = {"slug": ("name",)}
    fieldsets = (
        (None, {"fields": ("category", "name", "slug", "description", "cover", "featured")}),
        ("Integração com o YouTube", {"fields": ("youtube_playlist_url",), "description": "Opcional. O tema do site equivale à série do canal no YouTube."}),
    )


@admin.register(Article)
class ArticleAdmin(admin.ModelAdmin):
    list_display = ("title", "category_name", "theme", "article_number", "status", "featured", "published_at")
    list_filter = ("status", "featured", "theme__category", "theme")
    search_fields = ("title", "excerpt", "content", "author", "tags", "theme__name", "theme__category__name")
    prepopulated_fields = {"slug": ("title",)}
    readonly_fields = ("category_name", "views", "created_at", "updated_at", "reading_time")
    fieldsets = (
        ("Identificação", {"fields": ("theme", "category_name", "article_number", "title", "slug", "subtitle", "author")}),
        ("Conteúdo", {"fields": ("excerpt", "content", "references", "tags", "cover", "cover_alt", "reading_time")}),
        ("Publicação", {"fields": ("status", "published_at", "featured", "allow_comments", "views", "created_at", "updated_at")}),
        ("Buscadores (SEO)", {"fields": ("seo_title", "seo_description", "canonical_url")}),
        ("Integração com o YouTube", {"fields": ("youtube_url", "video_duration", "youtube_season", "youtube_episode"), "description": "Opcional. A numeração do artigo no site é independente da temporada e do episódio do YouTube."}),
    )

    class Media:
        js = ("articles/admin/article_number.js",)

    @admin.display(description="Categoria (derivada do tema)", ordering="theme__category__name")
    def category_name(self, obj):
        return obj.theme.category.name if obj.theme_id else "—"

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        field = super().formfield_for_foreignkey(db_field, request, **kwargs)
        if db_field.name == "theme":
            field.widget.attrs["data-next-number-url"] = reverse("admin:articles_article_next_number", args=[0])
        return field

    def get_urls(self):
        extra = [path("next-number/<int:theme_id>/", self.admin_site.admin_view(self.next_number_view), name="articles_article_next_number")]
        return extra + super().get_urls()

    @method_decorator(require_GET)
    def next_number_view(self, request, theme_id):
        # Restrito a quem pode cadastrar ou editar artigos (não apenas is_staff).
        if not (self.has_add_permission(request) or self.has_change_permission(request)):
            return JsonResponse({"detail": "Sem permissão."}, status=403)
        theme = Theme.objects.select_related("category").filter(pk=theme_id).first()
        if theme is None:
            raise Http404("Tema inexistente.")
        return JsonResponse({"next": Article.next_article_number(theme.pk), "category": theme.category.name})


@admin.register(Comment)
class CommentAdmin(admin.ModelAdmin):
    list_display = ("user", "article", "parent", "status", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("user__email", "user__first_name", "content", "article__title")
    actions = ("approve_comments",)

    @admin.action(description="Aprovar comentários selecionados")
    def approve_comments(self, request, queryset):
        queryset.update(status=Comment.Status.APPROVED)


@admin.register(ArticleView)
class ArticleViewAdmin(admin.ModelAdmin):
    list_display = ("article", "viewed_on", "created_at")
    list_filter = ("viewed_on",)
    readonly_fields = ("article", "visitor_hash", "viewed_on", "created_at")


admin.site.register(NewsletterSubscriber)
admin.site.register(ContactMessage)


from .models import AdPlacement, HomeSettings  # noqa: E402


@admin.register(AdPlacement)
class AdPlacementAdmin(admin.ModelAdmin):
    list_display = ("label", "key", "active", "desktop_size", "mobile_size", "order")
    list_editable = ("active",)
    readonly_fields = ("key",)


@admin.register(HomeSettings)
class HomeSettingsAdmin(admin.ModelAdmin):
    list_display = ("__str__", "featured_article", "updated_at")
    raw_id_fields = ("featured_article",)

    def has_add_permission(self, request):
        return not HomeSettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


# ---------- Bibliografia recomendada (Django Admin, complementar ao painel) ----------
from .models import ArticleBook, Book  # noqa: E402


@admin.register(Book)
class BookAdmin(admin.ModelAdmin):
    list_display = ("title", "author", "publisher", "year", "featured", "active", "updated_at")
    list_filter = ("active", "featured")
    search_fields = ("title", "subtitle", "author", "isbn", "publisher")
    prepopulated_fields = {"slug": ("title",)}
    raw_id_fields = ("cover_asset",)


@admin.register(ArticleBook)
class ArticleBookAdmin(admin.ModelAdmin):
    list_display = ("article", "book", "note", "order")
    search_fields = ("article__title", "book__title", "book__author")
    raw_id_fields = ("article", "book")
