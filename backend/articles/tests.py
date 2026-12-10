"""Testes de CARACTERIZACAO: documentam o comportamento ATUAL da API.

Nao sao testes de melhorias. Comportamentos preexistentes questionaveis
(ver comentarios "PREEXISTENTE") ficam registrados como estao; a correcao e
assunto da Fase 3. Bancos de teste sao descartaveis (criados e destruidos
pelo runner) e o e-mail usa o backend em memoria.
"""
import re

from django.contrib.auth import get_user_model
from django.core import mail
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIClient

from .models import Article, ArticleView, Category, Comment, ContactMessage, NewsletterSubscriber, Theme
from .testing import session_client

User = get_user_model()
PASSWORD = "Sup3r-Senha-Teste!"


class BaseCase(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.cat = Category.objects.create(name="Teologia", slug="teologia")
        self.theme = Theme.objects.create(category=self.cat, name="Serie", slug="serie")
        self.pub = Article.objects.create(theme=self.theme, title="A1", slug="a1", article_number=1, excerpt="e", content="<p>" + "palavra " * 440 + "</p>", status="published", featured=True)
        self.draft = Article.objects.create(theme=self.theme, title="Rascunho", slug="rascunho", article_number=2, excerpt="e", content="<p>x</p>")

    def login_client(self, email="leitor@example.com"):
        user = User.objects.create_user(username=email, email=email, first_name="Leitor", password=PASSWORD)
        client = session_client(user)
        return user, client


class ArticleTests(BaseCase):
    def test_list_only_published(self):
        data = self.api.get("/api/articles/").json()
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["results"][0]["slug"], "a1")

    def test_detail_published_and_draft(self):
        self.assertEqual(self.api.get("/api/articles/a1/").status_code, 200)
        self.assertEqual(self.api.get("/api/articles/rascunho/").status_code, 404)

    def test_write_methods_not_allowed(self):
        self.assertEqual(self.api.post("/api/articles/", {}, format="json").status_code, 405)

    def test_published_at_and_reading_time_set_on_save(self):
        self.pub.refresh_from_db()
        self.assertIsNotNone(self.pub.published_at)
        self.assertEqual(self.pub.reading_time, 2)
        self.assertIsNone(self.draft.published_at)

    def test_unique_article_number_per_theme(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Article.objects.create(theme=self.theme, title="Dup", slug="dup", article_number=1, excerpt="e", content="x")

    def test_filters_and_search(self):
        self.assertEqual(self.api.get("/api/articles/?featured=true").json()["count"], 1)
        self.assertEqual(self.api.get("/api/articles/?theme__slug=serie").json()["count"], 1)
        self.assertEqual(self.api.get("/api/articles/?search=A1").json()["count"], 1)
        self.assertEqual(self.api.get("/api/articles/?search=inexistente").json()["count"], 0)

    def test_detail_fields_include_tags_list_and_theme(self):
        data = self.api.get("/api/articles/a1/").json()
        self.assertEqual(data["tags_list"], [])
        self.assertEqual(data["theme"]["category"]["slug"], "teologia")


class CategoryThemeTests(BaseCase):
    def test_categories_and_themes_count_only_published(self):
        cats = self.api.get("/api/categories/").json()
        self.assertEqual(cats[0]["article_count"], 1)
        themes = self.api.get("/api/themes/").json()
        self.assertEqual(themes[0]["article_count"], 1)


class AuthTests(BaseCase):
    def _register(self, email="novo@example.com"):
        return self.api.post("/api/auth/register/", {"name": "Novo", "email": email, "password": PASSWORD}, format="json")

    def test_full_flow_register_activate_login_logout(self):
        r = self._register()
        self.assertEqual(r.status_code, 201)
        self.assertNotIn("activation_url", r.json())  # so aparece com DEBUG=True
        user = User.objects.get(email="novo@example.com")
        self.assertFalse(user.is_active)
        self.assertEqual(len(mail.outbox), 1)
        uid, token = re.search(r"/ativar/([^/]+)/(\S+)", mail.outbox[0].body).groups()
        login = {"email": "novo@example.com", "password": PASSWORD}
        self.assertEqual(self.api.post("/api/auth/login/", login, format="json").status_code, 400)
        act = self.api.post(f"/api/auth/activate/{uid}/{token}/", {}, format="json")
        self.assertEqual(act.status_code, 200)
        self.assertIn("session", act.json())
        self.assertNotIn("token", act.json())
        self.assertEqual(self.api.get("/api/auth/me/").status_code, 200)  # a ativação já abre a sessão
        client = APIClient()
        resp = client.post("/api/auth/login/", login, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(client.get("/api/auth/me/").json()["email"], "novo@example.com")
        self.assertEqual(client.post("/api/auth/logout/").status_code, 204)
        self.assertEqual(client.get("/api/auth/me/").status_code, 401)

    def test_duplicate_email_rejected(self):
        self._register()
        self.assertEqual(self._register("NOVO@example.com").status_code, 400)  # PREEXISTENTE: revela existencia da conta

    def test_weak_password_rejected(self):
        r = self.api.post("/api/auth/register/", {"name": "x", "email": "a@example.com", "password": "12345678"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_resend_activation_is_neutral(self):
        r = self.api.post("/api/auth/resend-activation/", {"email": "ninguem@example.com"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(mail.outbox), 0)
        self._register()
        mail.outbox.clear()
        self.api.post("/api/auth/resend-activation/", {"email": "novo@example.com"}, format="json")
        self.assertEqual(len(mail.outbox), 1)

    def test_invalid_activation_token(self):
        self._register()
        uid = re.search(r"/ativar/([^/]+)/", mail.outbox[0].body).group(1)
        self.assertEqual(self.api.post(f"/api/auth/activate/{uid}/token-invalido/", {}, format="json").status_code, 400)

    def test_me_requires_auth(self):
        self.assertEqual(self.api.get("/api/auth/me/").status_code, 401)


class CommentTests(BaseCase):
    URL = "/api/articles/a1/comments/"

    def test_anonymous_cannot_post(self):
        self.assertEqual(self.api.post(self.URL, {"content": "oi"}, format="json").status_code, 401)

    def test_comment_pending_until_approved(self):
        user, client = self.login_client()
        r = client.post(self.URL, {"content": "Bom texto"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(Comment.objects.get().status, Comment.Status.PENDING)
        self.assertEqual(self.api.get(self.URL).json()["results"], [])
        Comment.objects.update(status=Comment.Status.APPROVED)
        listed = self.api.get(self.URL).json()["results"]
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["author"], "Leitor")
        self.assertTrue(client.get(self.URL).json()["results"][0]["is_mine"])

    def test_reply_to_approved_comment_and_flattening(self):
        user, client = self.login_client()
        root = Comment.objects.create(article=self.pub, user=user, content="raiz", status="approved")
        child = Comment.objects.create(article=self.pub, user=user, content="filho", status="approved", parent=root)
        r = client.post(self.URL, {"content": "neto", "parent_id": child.id}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(Comment.objects.get(content="neto").parent_id, root.id)  # respostas sao achatadas

    def test_reply_to_unapproved_parent_rejected(self):
        user, client = self.login_client()
        pending = Comment.objects.create(article=self.pub, user=user, content="p")
        r = client.post(self.URL, {"content": "x", "parent_id": pending.id}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_comments_disabled(self):
        Article.objects.filter(pk=self.pub.pk).update(allow_comments=False)
        user, client = self.login_client()
        self.assertEqual(client.post(self.URL, {"content": "x"}, format="json").status_code, 403)

    def test_content_required(self):
        user, client = self.login_client()
        self.assertEqual(client.post(self.URL, {"content": ""}, format="json").status_code, 400)


class ViewCounterTests(BaseCase):
    URL = "/api/articles/a1/register-view/"

    def test_requires_visitor_id(self):
        self.assertEqual(self.api.post(self.URL, {}, format="json").status_code, 400)

    def test_counts_once_per_visitor(self):
        first = self.api.post(self.URL, {"visitor_id": "v1"}, format="json").json()
        again = self.api.post(self.URL, {"visitor_id": "v1"}, format="json").json()
        other = self.api.post(self.URL, {"visitor_id": "v2"}, format="json").json()
        self.assertEqual((first["counted"], first["views"]), (True, 1))
        self.assertEqual((again["counted"], again["views"]), (False, 1))
        self.assertEqual((other["counted"], other["views"]), (True, 2))
        self.assertEqual(ArticleView.objects.count(), 2)


class NewsletterContactTests(BaseCase):
    def test_newsletter_requires_consent(self):
        self.assertEqual(self.api.post("/api/newsletter/", {"email": "n@example.com", "consent": False}, format="json").status_code, 400)
        self.assertEqual(self.api.post("/api/newsletter/", {"email": "n@example.com", "consent": True}, format="json").status_code, 201)
        self.assertEqual(NewsletterSubscriber.objects.count(), 1)

    def test_newsletter_duplicate_rejected(self):
        payload = {"email": "n@example.com", "consent": True}
        self.api.post("/api/newsletter/", payload, format="json")
        self.assertEqual(self.api.post("/api/newsletter/", payload, format="json").status_code, 400)

    def test_contact_creates_message(self):
        payload = {"name": "A", "email": "a@example.com", "subject": "s", "message": "m", "privacy_consent": True}
        self.assertEqual(self.api.post("/api/contact/", payload, format="json").status_code, 201)
        self.assertEqual(ContactMessage.objects.count(), 1)

    def test_contact_without_consent_is_accepted(self):
        # PREEXISTENTE: o serializer nao exige privacy_consent (Fase 3).
        payload = {"name": "A", "email": "a@example.com", "subject": "s", "message": "m"}
        self.assertEqual(self.api.post("/api/contact/", payload, format="json").status_code, 201)
