"""Arquitetura editorial Categoria → Tema → Artigo.

Bancos descartáveis (runner de testes); e-mail em memória.
"""
import threading
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import Client, TestCase, TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Article, Category, Theme

User = get_user_model()


def make_article(theme, number=None, status="published", **extra):
    data = dict(theme=theme, title=extra.pop("title", f"Artigo {number}"), slug=extra.pop("slug", f"artigo-{theme.pk}-{number or 'auto'}-{status}-{Article.objects.count()}"), excerpt="e", content="<p>x</p>", status=status)
    if number is not None:
        data["article_number"] = number
    data.update(extra)
    return Article.objects.create(**data)


class EditorialBase(TestCase):
    def setUp(self):
        self.cat = Category.objects.create(name="Teologia", slug="teologia", icon="book-open")
        self.theme = Theme.objects.create(category=self.cat, name="Teologia para Iniciantes", slug="teologia-para-iniciantes")
        self.other = Theme.objects.create(category=self.cat, name="Escatologia Bíblica", slug="escatologia-biblica")


class ArticleNumberTests(EditorialBase):
    def test_check_constraint_rejects_zero(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_article(self.theme, 0)

    def test_unique_per_theme_but_independent_between_themes(self):
        make_article(self.theme, 1)
        make_article(self.other, 1)  # mesmo número em outro tema: permitido
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_article(self.theme, 1, slug="outro-slug")

    def test_next_number_considers_all_articles_including_drafts_and_gaps(self):
        self.assertEqual(Article.next_article_number(self.theme.pk), 1)
        make_article(self.theme, 1)
        make_article(self.theme, 5, status="draft")
        self.assertEqual(Article.next_article_number(self.theme.pk), 6)
        self.assertEqual(Article.next_article_number(self.other.pk), 1)

    def test_automatic_assignment_and_manual_override_without_renumbering(self):
        a = make_article(self.theme)
        b = make_article(self.theme)
        self.assertEqual((a.article_number, b.article_number), (1, 2))
        c = make_article(self.theme, 10)
        d = make_article(self.theme)
        self.assertEqual((c.article_number, d.article_number), (10, 11))
        b.delete()  # excluir não renumera os demais
        self.assertEqual(sorted(Article.objects.filter(theme=self.theme).values_list("article_number", flat=True)), [1, 10, 11])

    def test_validation_messages_in_portuguese(self):
        make_article(self.theme, 1)
        make_article(self.theme, 2)
        dup = Article(theme=self.theme, title="x", slug="x", excerpt="e", content="c", article_number=2)
        with self.assertRaises(ValidationError) as ctx:
            dup.full_clean()
        message = " ".join(ctx.exception.message_dict["article_number"])
        self.assertIn("Já existe o artigo nº 2", message)
        self.assertIn("Próximo número disponível: 3", message)
        zero = Article(theme=self.theme, title="z", slug="z", excerpt="e", content="c", article_number=0)
        with self.assertRaises(ValidationError):
            zero.full_clean()

    def test_moving_article_to_a_theme_with_same_number_is_rejected(self):
        make_article(self.theme, 1)
        moved = make_article(self.other, 1)
        moved.theme = self.theme
        with self.assertRaises(ValidationError):
            moved.full_clean()


class ConcurrentNumberingTests(TransactionTestCase):
    def test_parallel_automatic_assignment_yields_unique_numbers(self):
        if connection.vendor != "postgresql":
            self.skipTest("Proteção contra concorrência é validada no PostgreSQL.")
        cat = Category.objects.create(name="C", slug="c")
        theme = Theme.objects.create(category=cat, name="T", slug="t")
        errors, workers = [], 8

        def create(index):
            try:
                Article.objects.create(theme=theme, title=f"A{index}", slug=f"a{index}", excerpt="e", content="c")
            except Exception as exc:  # noqa: BLE001
                errors.append(repr(exc))
            finally:
                connection.close()

        threads = [threading.Thread(target=create, args=(i,)) for i in range(workers)]
        for t in threads: t.start()
        for t in threads: t.join()
        self.assertEqual(errors, [])
        self.assertEqual(sorted(Article.objects.values_list("article_number", flat=True)), list(range(1, workers + 1)))


class YouTubeFieldsTests(EditorialBase):
    def test_optional_and_validated(self):
        a = make_article(self.theme, 1)
        a.full_clean()  # nulos são válidos
        for field in ("youtube_season", "youtube_episode"):
            setattr(a, field, 0)
            with self.assertRaises(ValidationError):
                a.full_clean()
            setattr(a, field, None)
        a.youtube_season, a.youtube_episode = 2, 15
        a.full_clean()
        a.save()
        self.assertEqual(Article.objects.get(pk=a.pk).article_number, 1)  # numeração independente do YouTube

    def test_check_constraints_in_database(self):
        a = make_article(self.theme, 1)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Article.objects.filter(pk=a.pk).update(youtube_season=0)

    def test_playlist_url_validated(self):
        self.theme.youtube_playlist_url = "isto-nao-e-url"
        with self.assertRaises(ValidationError):
            self.theme.full_clean()
        self.theme.youtube_playlist_url = "https://www.youtube.com/playlist?list=PL123"
        self.theme.full_clean()


class EditorialApiTests(EditorialBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.a1 = make_article(self.theme, 1, slug="a1")
        self.a3 = make_article(self.theme, 3, slug="a3")
        self.draft = make_article(self.theme, 4, status="draft", slug="rasc")
        self.a5 = make_article(self.theme, 5, slug="a5")
        self.o1 = make_article(self.other, 1, slug="o1", published_at=timezone.now() + timedelta(days=1))

    def test_contract_uses_article_number_only(self):
        data = self.api.get("/api/articles/a1/").json()
        self.assertEqual(data["article_number"], 1)
        self.assertNotIn("episode_number", data)

    def test_general_list_keeps_latest_first_and_has_no_neighbors(self):
        results = self.api.get("/api/articles/").json()["results"]
        self.assertEqual(results[0]["slug"], "o1")  # mais recente primeiro
        self.assertNotIn("previous_article", results[0])

    def test_theme_listing_defaults_to_ascending_number_and_allows_explicit_ordering(self):
        slugs = [a["slug"] for a in self.api.get("/api/articles/?theme__slug=teologia-para-iniciantes").json()["results"]]
        self.assertEqual(slugs, ["a1", "a3", "a5"])  # rascunho nunca aparece
        desc = [a["slug"] for a in self.api.get("/api/articles/?theme__slug=teologia-para-iniciantes&ordering=-article_number").json()["results"]]
        self.assertEqual(desc, ["a5", "a3", "a1"])

    def test_previous_and_next_only_published_same_theme_respecting_gaps(self):
        mid = self.api.get("/api/articles/a3/").json()
        self.assertEqual(mid["previous_article"]["slug"], "a1")
        self.assertEqual(mid["next_article"]["slug"], "a5")  # pula a lacuna (4 é rascunho)
        first = self.api.get("/api/articles/a1/").json()
        self.assertIsNone(first["previous_article"])
        self.assertEqual(first["next_article"]["article_number"], 3)
        last = self.api.get("/api/articles/a5/").json()
        self.assertIsNone(last["next_article"])
        self.assertIsNone(self.api.get("/api/articles/o1/").json()["previous_article"])  # outro tema não interfere

    def test_new_category_and_theme_appear_automatically_with_icon(self):
        Category.objects.create(name="Cultura", slug="cultura", icon="landmark", order=9)
        Category.objects.create(name="Sem ícone", slug="sem-icone", order=10)
        cats = {c["slug"]: c for c in self.api.get("/api/categories/").json()}
        self.assertEqual(cats["cultura"]["icon"], "landmark")
        self.assertEqual(cats["sem-icone"]["icon"], "")
        self.assertEqual(cats["teologia"]["article_count"], 4)  # só publicados: 1,3,5 + outro tema
        Theme.objects.create(category=cats_obj(cats["cultura"]["id"]), name="Novo", slug="novo", youtube_playlist_url="https://www.youtube.com/playlist?list=PL1")
        themes = {t["slug"]: t for t in self.api.get("/api/themes/").json()}
        self.assertEqual(themes["novo"]["youtube_playlist_url"], "https://www.youtube.com/playlist?list=PL1")


def cats_obj(pk):
    return Category.objects.get(pk=pk)


class AdminNumberingTests(EditorialBase):
    def setUp(self):
        super().setUp()
        make_article(self.theme, 1)
        make_article(self.theme, 7, status="draft")
        self.url = lambda theme_id: reverse("admin:articles_article_next_number", args=[theme_id])

    def test_requires_login_and_article_permissions_not_just_staff(self):
        self.assertEqual(Client().get(self.url(self.theme.pk)).status_code, 302)
        staff = User.objects.create_user("equipe", "e@example.com", "Senha-Valida-123!", is_staff=True)
        c = Client(); c.force_login(staff)
        self.assertEqual(c.get(self.url(self.theme.pk)).status_code, 403)  # staff sem permissão de artigo
        staff.user_permissions.add(Permission.objects.get(codename="add_article"))
        c = Client(); c.force_login(User.objects.get(pk=staff.pk))
        r = c.get(self.url(self.theme.pk))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {"next": 8, "category": "Teologia"})  # considera o rascunho

    def test_only_get_and_unknown_theme(self):
        admin = User.objects.create_superuser("adm", "a@example.com", "Senha-Valida-123!")
        c = Client(); c.force_login(admin)
        self.assertEqual(c.post(self.url(self.theme.pk)).status_code, 405)
        self.assertEqual(c.get(self.url(99999)).status_code, 404)
        self.assertEqual(c.get(self.url(self.other.pk)).json()["next"], 1)

    def test_add_form_labels_and_automatic_number_and_clear_error(self):
        admin = User.objects.create_superuser("adm", "a@example.com", "Senha-Valida-123!")
        c = Client(); c.force_login(admin)
        page = c.get(reverse("admin:articles_article_add")).content.decode()
        self.assertIn("Número do artigo no tema", page)
        self.assertIn("Integração com o YouTube", page)
        self.assertIn("articles/admin/article_number.js", page)
        base = {"theme": self.theme.pk, "title": "Novo", "slug": "novo", "author": "W. Martins", "excerpt": "e", "content": "<p>x</p>", "status": "draft", "allow_comments": "on", "article_number": ""}
        r = c.post(reverse("admin:articles_article_add"), base)
        self.assertEqual(r.status_code, 302)
        self.assertEqual(Article.objects.get(slug="novo").article_number, 8)  # em branco → próximo
        dup = dict(base, slug="novo-2", title="Novo 2", article_number="1")
        r = c.post(reverse("admin:articles_article_add"), dup)
        self.assertEqual(r.status_code, 200)
        self.assertIn("Já existe o artigo nº 1", r.content.decode())
        manual = dict(base, slug="novo-3", title="Novo 3", article_number="20")
        self.assertEqual(c.post(reverse("admin:articles_article_add"), manual).status_code, 302)
        self.assertEqual(Article.objects.get(slug="novo-3").article_number, 20)  # número manual livre aceito


class MigrationPreservationTests(TransactionTestCase):
    """0004 → 0006 preserva os dados; 0006 só altera os ícones das 4 categorias existentes."""

    start = [("articles", "0004_comment_parent")]
    target = [("articles", "0006_category_icon_keys")]

    def setUp(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.start)
        apps = executor.loader.project_state(self.start).apps
        Cat, Th, Art = (apps.get_model("articles", n) for n in ("Category", "Theme", "Article"))
        cat = Cat.objects.create(name="Teologia", slug="teologia", icon="✦")
        Cat.objects.create(name="Personalizada", slug="personalizada", icon="X")
        th = Th.objects.create(category=cat, name="T", slug="t")
        for n in (1, 2, 4):
            Art.objects.create(theme=th, title=f"A{n}", slug=f"a{n}", episode_number=n, excerpt="e", content="c", status="published")
        self.ids = dict(Art.objects.values_list("slug", "id"))

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_forward_preserves_values_and_converts_only_known_icons_then_reverses(self):
        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(self.target)
        apps = executor.loader.project_state(self.target).apps
        Art, Cat = apps.get_model("articles", "Article"), apps.get_model("articles", "Category")
        self.assertEqual({a.slug: (a.id, a.article_number) for a in Art.objects.all()}, {"a1": (self.ids["a1"], 1), "a2": (self.ids["a2"], 2), "a4": (self.ids["a4"], 4)})
        self.assertEqual(Cat.objects.get(slug="teologia").icon, "book-open")
        self.assertEqual(Cat.objects.get(slug="personalizada").icon, "X")  # não tocada
        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(self.start)
        apps = executor.loader.project_state(self.start).apps
        self.assertEqual(sorted(apps.get_model("articles", "Article").objects.values_list("episode_number", flat=True)), [1, 2, 4])
        self.assertEqual(apps.get_model("articles", "Category").objects.get(slug="teologia").icon, "✦")
