"""Bibliografia recomendada: modelo, painel (cadastro, busca, associação ao artigo) e API pública. Dados descartáveis."""
from decimal import Decimal

from django.contrib.admin.models import LogEntry
from django.db import IntegrityError
from django.db.models.deletion import ProtectedError
from rest_framework.test import APIClient

from .models import ArticleBook, Book
from .test_admin_api import AdminBase

AFF = "https://www.exemplo-loja.test/livro?tag=afiliado-20"


def make_book(**kw):
    data = dict(title="Confissões", author="Agostinho de Hipona", slug=kw.pop("slug", "confissoes"), short_description="Clássico da espiritualidade cristã.", affiliate_url=AFF)
    data.update(kw)
    return Book.objects.create(**data)


class BookModelTests(AdminBase):
    def test_book_reused_in_many_articles_and_unique_per_article(self):
        book = make_book()
        a1, a2 = self.article(slug="a1"), self.article(slug="a2", article_number=2)
        ArticleBook.objects.create(article=a1, book=book)
        ArticleBook.objects.create(article=a2, book=book)
        self.assertEqual(book.article_links.count(), 2)
        with self.assertRaises(IntegrityError):
            ArticleBook.objects.create(article=a1, book=book)

    def test_linked_book_is_protected_and_article_delete_cascades_links(self):
        book = make_book()
        art = self.article()
        ArticleBook.objects.create(article=art, book=book)
        with self.assertRaises(ProtectedError):
            book.delete()
        art.delete()
        self.assertFalse(ArticleBook.objects.exists())
        book.delete()


class BookAdminApiTests(AdminBase):
    def test_create_generates_slug_and_validates_affiliate_and_isbn(self):
        c = self.client_for(self.root)
        r = c.post("/api/admin/books/", {"title": "Teologia Sistemática", "author": "Louis Berkhof", "short_description": "Obra de referência.", "affiliate_url": AFF, "isbn": "978-85-7622-000-0", "rating": "4.8", "rating_count": 120}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["slug"], "teologia-sistematica-louis-berkhof")
        self.assertTrue(LogEntry.objects.filter(object_repr__startswith="Teologia Sistemática").exists())
        bad = c.post("/api/admin/books/", {"title": "X", "author": "Y", "short_description": "Z", "affiliate_url": "javascript:alert(1)"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertIn("affiliate_url", bad.json())
        bad = c.post("/api/admin/books/", {"title": "X", "author": "Y", "short_description": "Z", "affiliate_url": AFF, "isbn": "123"}, format="json")
        self.assertIn("isbn", bad.json())
        bad = c.post("/api/admin/books/", {"title": "X", "author": "Y", "short_description": "Z", "affiliate_url": AFF, "rating": "5.5"}, format="json")
        self.assertIn("rating", bad.json())

    def test_list_filters_active_and_delete_protected(self):
        c = self.client_for(self.root)
        book = make_book()
        make_book(title="Inativo", slug="inativo", active=False)
        self.assertEqual(c.get("/api/admin/books/?active=true").json()["count"], 1)
        ArticleBook.objects.create(article=self.article(), book=book)
        r = c.delete(f"/api/admin/books/{book.pk}/")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json()["code"], "protected")
        self.assertTrue(Book.objects.filter(pk=book.pk).exists())

    def test_lookup_by_title_or_author_ignores_accents_and_case(self):
        make_book()
        make_book(title="Teologia Sistemática", author="Louis Berkhof", slug="ts")
        c = self.client_for(self.root)
        self.assertEqual([b["title"] for b in c.get("/api/admin/books/lookup/?q=sistematica").json()], ["Teologia Sistemática"])
        self.assertEqual([b["title"] for b in c.get("/api/admin/books/lookup/?q=AGOSTINHO").json()], ["Confissões"])
        self.assertEqual(len(c.get("/api/admin/books/lookup/?q=").json()), 2)

    def test_editor_can_lookup_and_associate_but_not_manage_books(self):
        editor = self.staff("Editor")
        c = self.client_for(editor)
        make_book()
        self.assertEqual(c.get("/api/admin/books/").status_code, 403)  # cadastro: permissão própria do modelo
        self.assertEqual(c.get("/api/admin/books/lookup/?q=conf").status_code, 200)
        # Cadastro, edição (inclusive link de afiliado e ativação) e exclusão: só administrador, também para o Publicador.
        book = Book.objects.get(slug="confissoes")
        for group, email in (("Editor", None), ("Publicador", "pub@example.com")):
            user = editor if email is None else self.staff(group, email=email)
            cl = c if email is None else self.client_for(user)
            self.assertEqual(cl.post("/api/admin/books/", {"title": "Novo", "author": "A", "short_description": "x", "affiliate_url": AFF}, format="json").status_code, 403, group)
            self.assertEqual(cl.patch(f"/api/admin/books/{book.pk}/", {"active": False, "affiliate_url": "https://outra.test/x"}, format="json").status_code, 403, group)
            self.assertEqual(cl.delete(f"/api/admin/books/{book.pk}/").status_code, 403, group)
        book.refresh_from_db()
        self.assertTrue(book.active)
        self.assertEqual(book.affiliate_url, AFF)
        self.assertEqual(Book.objects.count(), 1)

    def test_article_books_replace_order_dedupe_and_notes(self):
        c = self.client_for(self.root)
        art = self.article()
        b1, b2, b3 = make_book(), make_book(title="B", slug="b"), make_book(title="C", slug="c")
        r = c.put(f"/api/admin/articles/{art.pk}/books/", {"items": [{"book": b2.pk, "note": "Referência principal"}, {"book": b1.pk}, {"book": b2.pk}, {"book": b3.pk, "note": "Leitura complementar"}]}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual([row["book"]["id"] for row in r.json()], [b2.pk, b1.pk, b3.pk])
        self.assertEqual(r.json()[0]["note"], "Referência principal")
        r = c.put(f"/api/admin/articles/{art.pk}/books/", {"items": [{"book": b3.pk}, {"book": b2.pk}]}, format="json")
        self.assertEqual([row["book"]["id"] for row in r.json()], [b3.pk, b2.pk])
        self.assertEqual(list(art.book_links.values_list("order", flat=True)), [0, 1])
        self.assertEqual(c.get(f"/api/admin/articles/{art.pk}/books/").json()[0]["book"]["id"], b3.pk)
        self.assertEqual(c.put(f"/api/admin/articles/{art.pk}/books/", {"items": [{"book": 99999}]}, format="json").status_code, 400)

    def test_published_article_requires_confirmation(self):
        c = self.client_for(self.root)
        art = self.article(status="published")
        book = make_book()
        r = c.put(f"/api/admin/articles/{art.pk}/books/", {"items": [{"book": book.pk}]}, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json()["code"], "confirmation_required")
        r = c.put(f"/api/admin/articles/{art.pk}/books/", {"items": [{"book": book.pk}]}, format="json", HTTP_X_CONFIRM_PUBLIC_UPDATE="true")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(art.book_links.count(), 1)

    def test_reader_cannot_use_admin_book_endpoints(self):
        self.assertEqual(APIClient().get("/api/admin/books/lookup/?q=a").status_code, 401)


class BookPublicApiTests(AdminBase):
    def test_article_detail_lists_only_active_books_in_order(self):
        art = self.article(status="published")
        b1 = make_book(rating=Decimal("4.7"), rating_count=300)
        b2 = make_book(title="Inativo", slug="inativo", active=False)
        b3 = make_book(title="Sem nota", slug="sem-nota", rating_count=50)
        ArticleBook.objects.create(article=art, book=b3, order=0, note="Obra introdutória")
        ArticleBook.objects.create(article=art, book=b2, order=1)
        ArticleBook.objects.create(article=art, book=b1, order=2)
        books = APIClient().get(f"/api/articles/{art.slug}/").json()["books"]
        self.assertEqual([b["title"] for b in books], ["Sem nota", "Confissões"])
        self.assertEqual(books[0]["note"], "Obra introdutória")
        self.assertIsNone(books[0]["rating_count"])  # sem avaliação cadastrada, a quantidade não aparece
        self.assertEqual(books[1]["rating"], 4.7)
        self.assertEqual(books[1]["affiliate_url"], AFF)

    def test_book_list_active_featured_first_with_published_articles(self):
        published, draft = self.article(slug="pub", status="published"), self.article(slug="rasc", article_number=2)
        b1 = make_book(title="A", slug="a")
        b2 = make_book(title="Z", slug="z", featured=True)
        make_book(title="Oculto", slug="oculto", active=False)
        ArticleBook.objects.create(article=published, book=b1)
        ArticleBook.objects.create(article=draft, book=b1)
        data = APIClient().get("/api/books/").json()
        self.assertEqual([b["title"] for b in data], ["Z", "A"])
        self.assertEqual(data[1]["articles"], [{"title": published.title, "slug": "pub"}])
        self.assertEqual(data[1]["article_count"], 1)
        self.assertEqual([b["title"] for b in APIClient().get("/api/books/?q=z").json()], ["Z"])
        self.assertEqual(APIClient().get("/api/books/?page=1").json()["count"], 2)
