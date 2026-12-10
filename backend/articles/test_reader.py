"""Página do artigo: favoritos (autorização, unicidade, isolamento), contexto do tema, recomendações e autor neutro."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Article, Category, Comment, SavedArticle, Theme
from .testing import session_client

User = get_user_model()


class ReaderFeaturesTests(TestCase):
    def setUp(self):
        cat = Category.objects.create(name="Teologia", slug="teologia", icon="book-open")
        self.theme = Theme.objects.create(category=cat, name="Série", slug="serie")
        now = timezone.now()
        # numeração com lacunas (1, 2, 5, 7, 9) e um rascunho (nº 6) que não entra na sequência
        for n in (1, 2, 5, 7, 9):
            Article.objects.create(theme=self.theme, title=f"A{n}", slug=f"a{n}", excerpt="r", content="<p>t</p>", article_number=n, status="published", published_at=now)
        Article.objects.create(theme=self.theme, title="R6", slug="r6", excerpt="r", content="<p>t</p>", article_number=6, status="draft")
        self.ana = User.objects.create_user("ana@example.com", "ana@example.com", "Senha-Forte-123!", first_name="Ana")
        self.bia = User.objects.create_user("bia@example.com", "bia@example.com", "Senha-Forte-123!", first_name="")

    def client_for(self, user):
        c = APIClient()
        c.cookies.update(session_client(user).cookies)
        return c

    def test_study_context_respects_gaps_and_drafts(self):
        data = self.client.get("/api/articles/a7/").json()
        self.assertEqual((data["study"]["position"], data["study"]["total"]), (4, 5))
        self.assertEqual([r["article_number"] for r in data["study"]["recommendations"]], [2, 5, 9])
        self.assertNotIn("a7", [r["slug"] for r in data["study"]["recommendations"]])
        self.assertFalse(data["saved"])
        first = self.client.get("/api/articles/a1/").json()["study"]
        self.assertEqual((first["position"], [r["article_number"] for r in first["recommendations"]]), (1, [2, 5, 7]))
        self.assertNotIn("study", self.client.get("/api/articles/").json()["results"][0])  # só no detalhe

    def test_save_requires_auth_and_is_unique_and_isolated(self):
        self.assertEqual(self.client.post("/api/articles/a1/save/").status_code, 401)
        ana, bia = self.client_for(self.ana), self.client_for(self.bia)
        self.assertTrue(ana.post("/api/articles/a1/save/").json()["saved"])
        self.assertTrue(ana.post("/api/articles/a1/save/").json()["saved"])  # idempotente
        self.assertEqual(SavedArticle.objects.filter(user=self.ana).count(), 1)
        self.assertTrue(ana.get("/api/articles/a1/").json()["saved"])
        self.assertFalse(bia.get("/api/articles/a1/").json()["saved"])
        self.assertEqual(bia.get("/api/saved-articles/").json()["count"], 0)
        self.assertEqual(ana.get("/api/saved-articles/").json()["results"][0]["article"]["slug"], "a1")
        self.assertFalse(bia.delete("/api/articles/a1/save/").json()["saved"])  # não remove o favorito de outra pessoa
        self.assertTrue(SavedArticle.objects.filter(user=self.ana).exists())
        self.assertFalse(ana.delete("/api/articles/a1/save/").json()["saved"])
        self.assertEqual(self.client.get("/api/saved-articles/").status_code, 401)
        self.assertEqual(ana.post("/api/articles/r6/save/").status_code, 404)  # rascunho não pode ser salvo

    def test_comment_author_neutral_and_count(self):
        art = Article.objects.get(slug="a1")
        Comment.objects.create(article=art, user=self.bia, content="oi", status="approved")
        Comment.objects.create(article=art, user=self.ana, content="pendente", status="pending")
        data = self.client.get("/api/articles/a1/comments/").json()["results"][0]
        self.assertEqual(data["author"], "Leitor")
        self.assertNotIn("bia@example.com", str(data))
        self.assertEqual(self.client.get("/api/articles/a1/").json()["comments_count"], 1)


class SavedLibraryTests(TestCase):
    """Biblioteca pessoal: filtros, ordenação, paginação, despublicação e isolamento."""
    def setUp(self):
        now = timezone.now()
        self.cat_a = Category.objects.create(name="Teologia", slug="teologia", icon="book-open")
        self.cat_b = Category.objects.create(name="História", slug="historia", icon="landmark")
        t1 = Theme.objects.create(category=self.cat_a, name="Graça", slug="graca")
        t2 = Theme.objects.create(category=self.cat_b, name="Reforma", slug="reforma")
        self.user = User.objects.create_user("leo@example.com", "leo@example.com", "Senha-Forte-123!", first_name="Leo")
        self.other = User.objects.create_user("eva@example.com", "eva@example.com", "Senha-Forte-123!", first_name="Eva")
        self.c = session_client(self.user)
        for n in range(1, 15):  # 14 favoritos: 10 de Graça e 4 de Reforma
            art = Article.objects.create(theme=t1 if n <= 10 else t2, title=f"{'Zeta' if n == 1 else 'Alfa' if n == 2 else 'Artigo'} {n:02d}", slug=f"s{n}", excerpt="Resumo sobre justificação" if n == 3 else "r", content="<p>t</p>", article_number=n, status="published", published_at=now)
            SavedArticle.objects.create(user=self.user, article=art)
        SavedArticle.objects.create(user=self.other, article=Article.objects.get(slug="s1"))

    def get(self, query=""):
        r = self.c.get(f"/api/saved-articles/{query}")
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_pagination_ordering_and_filters(self):
        first = self.get()
        self.assertEqual((first["count"], len(first["results"])), (14, 12))
        self.assertEqual(len(self.get("?page=2")["results"]), 2)
        self.assertEqual(first["results"][0]["article"]["slug"], "s14")  # salvo mais recentemente
        self.assertEqual(self.get("?ordering=antigos")["results"][0]["article"]["slug"], "s1")
        self.assertEqual(self.get("?ordering=titulo")["results"][0]["article"]["title"], "Alfa 02")
        self.assertEqual(self.get("?category=historia")["count"], 4)
        self.assertEqual(self.get("?category=teologia&theme=graca")["count"], 10)
        self.assertEqual(self.get("?category=teologia&theme=reforma")["count"], 0)
        self.assertEqual(self.get("?search=justifica")["count"], 1)
        item = first["results"][0]
        self.assertEqual(set(item), {"id", "saved_at", "article"})
        self.assertEqual(item["article"]["theme"]["category"]["slug"], "historia")
        self.assertNotIn("email", str(first))
        self.assertEqual(self.c.get("/api/saved-articles/?page=9").status_code, 404)

    def test_unpublished_hidden_but_link_preserved(self):
        Article.objects.filter(slug="s14").update(status="draft")
        self.assertEqual(self.get()["count"], 13)
        self.assertTrue(SavedArticle.objects.filter(user=self.user, article__slug="s14").exists())
        Article.objects.filter(slug="s14").update(status="published")
        self.assertEqual(self.get()["count"], 14)

    def test_isolation_and_auth(self):
        self.assertEqual(APIClient().get("/api/saved-articles/").status_code, 401)
        self.assertEqual(self.get(f"?user={self.other.pk}")["count"], 14)  # parâmetro de outro usuário é ignorado
        eva = session_client(self.other)
        data = eva.get("/api/saved-articles/").json()
        self.assertEqual((data["count"], data["results"][0]["article"]["slug"]), (1, "s1"))
        self.assertEqual(Article.objects.count(), 14)  # remover favorito nunca exclui o artigo
        self.c.delete("/api/articles/s1/save/")
        self.assertEqual((Article.objects.filter(slug="s1").count(), self.get()["count"]), (1, 13))
