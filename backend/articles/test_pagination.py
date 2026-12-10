"""Paginação global: limites, ordenação estável, filtros combinados, páginas inválidas e permissões."""
from django.utils import timezone

from .models import Article, Category, Comment, Theme
from .test_admin_api import AdminBase


class PaginationTests(AdminBase):
    def setUp(self):
        super().setUp()
        self.other = Category.objects.create(name="História Geral", slug="historia-geral", icon="landmark")
        now = timezone.now()
        # 30 publicados no tema (mesma data de publicação: o desempate precisa ser determinístico) + 5 rascunhos
        for n in range(1, 31):
            self.article(slug=f"pub-{n:02d}", title=f"Publicado {n:02d}", article_number=n, status="published", published_at=now)
        for n in range(31, 36):
            self.article(slug=f"rasc-{n}", title=f"Rascunho {n}", article_number=n, status="draft")
        for n in range(1, 16):
            Theme.objects.create(category=self.cat, name=f"Tema {n:02d}", slug=f"tema-{n:02d}")

    def ids(self, client, url):
        r = client.get(url)
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_public_articles_12_per_page_no_duplicates(self):
        seen, page = [], 1
        while True:
            data = self.ids(self.client, f"/api/articles/?page={page}")
            self.assertEqual(data["count"], 30)  # rascunhos não aparecem
            self.assertLessEqual(len(data["results"]), 12)
            seen += [a["id"] for a in data["results"]]
            if not data["next"]: break
            page += 1
        self.assertEqual(page, 3)
        self.assertEqual(len(seen), 30)
        self.assertEqual(len(set(seen)), 30)

    def test_public_theme_keeps_ascending_order_across_pages(self):
        p1 = self.ids(self.client, "/api/articles/?theme__slug=iniciantes&page=1")["results"]
        p3 = self.ids(self.client, "/api/articles/?theme__slug=iniciantes&page=3")["results"]
        self.assertEqual([a["article_number"] for a in p1], list(range(1, 13)))
        self.assertEqual([a["article_number"] for a in p3], list(range(25, 31)))

    def test_public_search_and_category_counts(self):
        data = self.ids(self.client, "/api/articles/?search=Publicado&page=3")
        self.assertEqual((data["count"], len(data["results"])), (30, 6))
        self.assertEqual(self.ids(self.client, "/api/articles/?theme__category__slug=historia-geral")["count"], 0)
        self.assertEqual(len(self.ids(self.client, "/api/articles/?page_size=1000")["results"]), 30)
        from .pagination import PublicPagination
        self.assertEqual(PublicPagination.max_page_size, 48)  # limite máximo

    def test_public_invalid_page_is_404(self):
        self.assertEqual(self.client.get("/api/articles/?page=99").status_code, 404)

    def test_public_themes_optional_pagination(self):
        full = self.ids(self.client, "/api/themes/")
        self.assertIsInstance(full, list)  # menus e seletores continuam recebendo a lista completa
        paged = self.ids(self.client, "/api/themes/?page=2")
        self.assertEqual(paged["count"], 16)
        self.assertEqual(len(paged["results"]), 4)

    def test_public_comments_20_roots_with_replies(self):
        art = Article.objects.get(slug="pub-01")
        roots = [Comment.objects.create(article=art, user=self.root, content=f"c{n}", status="approved") for n in range(25)]
        Comment.objects.create(article=art, user=self.root, content="resposta", status="approved", parent=roots[0])
        Comment.objects.create(article=art, user=self.root, content="pendente", status="pending")
        p1 = self.ids(self.client, "/api/articles/pub-01/comments/")
        self.assertEqual((p1["count"], len(p1["results"]), p1["contributions"]), (25, 20, 26))
        self.assertEqual(len(p1["results"][0]["replies"]), 1)
        self.assertEqual(len(self.ids(self.client, "/api/articles/pub-01/comments/?page=2")["results"]), 5)

    def test_admin_page_size_limits_and_stability(self):
        c = self.client_for(self.root)
        data = self.ids(c, "/api/admin/articles/?page_size=10&ordering=title")
        self.assertEqual((data["count"], len(data["results"])), (35, 10))
        self.assertEqual(len(self.ids(c, "/api/admin/articles/?page_size=500")["results"]), 35)  # máx. 100
        seen = []
        for page in (1, 2):  # ordenação com empates (mesma situação) continua sem repetição
            seen += [a["id"] for a in self.ids(c, f"/api/admin/articles/?ordering=status&page_size=20&page={page}")["results"]]
        self.assertEqual(len(set(seen)), 35)
        self.assertEqual(self.ids(c, f"/api/admin/articles/?status=draft&category={self.cat.pk}&search=Rascunho&page_size=10")["count"], 5)
        self.assertEqual(self.ids(c, f"/api/admin/articles/?status=published&search=Rascunho")["count"], 0)
        self.assertEqual(self.ids(c, f"/api/admin/articles/?category={self.other.pk}")["count"], 0)

    def test_admin_categories_optional_and_audit_30(self):
        c = self.client_for(self.root)
        self.assertIsInstance(self.ids(c, "/api/admin/categories/"), list)
        self.assertEqual(self.ids(c, "/api/admin/categories/?page=1&page_size=1")["count"], 2)
        self.assertIn("count", self.ids(c, "/api/admin/audit/"))
        from .admin_api.views import AuditViewSet, MediaViewSet
        self.assertEqual((AuditViewSet.pagination_class.page_size, MediaViewSet.pagination_class.page_size), (30, 24))

    def test_admin_pagination_respects_permissions(self):
        mod = self.client_for(self.staff("Moderador", "mod@example.com"))
        self.assertEqual(mod.get("/api/admin/articles/?page=1").status_code, 403)
        self.assertEqual(mod.get("/api/admin/comments/?page=1").status_code, 200)
