"""Módulos editoriais públicos: só publicados, ordenação estável, mais lidos com visualizações reais, sem corpo do texto."""
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Article, Category, SavedArticle, Theme


class EditorialTests(TestCase):
    def setUp(self):
        now = timezone.now()
        cat = Category.objects.create(name="História", slug="historia")
        theme = Theme.objects.create(category=cat, name="Reforma", slug="reforma")
        mk = lambda n, days, views=0, **kw: Article.objects.create(theme=theme, title=f"A{n}", slug=f"a{n}", excerpt="r", content="<p>corpo</p>", article_number=n, views=views, published_at=now - timezone.timedelta(days=days), **kw)
        self.a = [mk(1, 5, 10, status="published"), mk(2, 1, 0, status="published"), mk(3, 3, 30, status="published"), mk(4, 2, 30, status="published")]
        mk(5, 0, 99, status="draft")
        self.client = APIClient()

    def test_latest_and_most_read(self):
        data = self.client.get("/api/editorial/?limit=3").json()
        self.assertEqual([a["slug"] for a in data["latest"]], ["a2", "a4", "a3"])  # rascunho excluído, mais recentes primeiro
        self.assertEqual([a["slug"] for a in data["most_read"]], ["a4", "a3", "a1"])  # empate em views: mais recente primeiro; views 0 fora
        item = data["latest"][0]
        self.assertNotIn("content", item)
        self.assertEqual(item["theme"]["category"]["name"], "História")
        self.assertFalse(item["saved"])

    def test_saved_flag_and_bounded_queries(self):
        user = get_user_model().objects.create_user("leitor", "leitor@example.com", "Senha-Forte-123!")
        SavedArticle.objects.create(user=user, article=self.a[1])
        self.client.force_authenticate(user)
        with CaptureQueriesContext(connection) as queries:
            data = self.client.get("/api/editorial/").json()
        self.assertLessEqual(len(queries), 4)  # latest + mais lidos + salvos (+ sessão): sem N+1
        self.assertEqual({a["slug"]: a["saved"] for a in data["latest"]}["a2"], True)
