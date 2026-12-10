"""Personagens históricos: modelagem, painel (rascunho, publicação, permissões, relações, versões) e API pública. Dados descartáveis."""
from django.contrib.admin.models import LogEntry
from django.db import IntegrityError, transaction
from django.db.models.deletion import ProtectedError

from .models import (
    AcademicReference, AdPlacement, Article, Book, HistoricalPeriod, KnowledgeArea, Person, PersonBook, PersonReference, PersonRelation,
)
from .test_admin_api import AdminBase

CONFIRM = {"HTTP_X_CONFIRM_PUBLIC_UPDATE": "true"}


def person(**kw):
    data = dict(name="Agostinho de Hipona", slug=kw.pop("slug", "agostinho"), summary="Bispo de Hipona.", biography="<p>Texto</p>")
    data.update(kw)
    return Person.objects.create(**data)


class PeopleBase(AdminBase):
    def setUp(self):
        super().setUp()
        self.period = HistoricalPeriod.objects.create(name="Antiguidade tardia", slug="antiguidade-tardia", order=1)
        self.area = KnowledgeArea.objects.create(name="Teologia", slug="teologia")
        self.admin = self.client_for(self.root)


class PersonModelTests(PeopleBase):
    def test_dates_sort_keys_search_and_sanitized_html(self):
        p = person(birth_year=354, birth_month=11, birth_day=13, birth_precision="day", death_year=430, death_precision="year", biography='<p onclick="x()">Oi<script>1</script></p>')
        self.assertEqual(p.birth_sort, 3541113)
        self.assertNotIn("script", p.biography)
        self.assertNotIn("onclick", p.biography)
        self.assertIn("agostinho de hipona", p.search_text)

    def test_cannot_relate_to_self_and_protected_links(self):
        a, b = person(), person(name="Tomás de Aquino", slug="tomas")
        with self.assertRaises(IntegrityError), transaction.atomic():
            PersonRelation.objects.create(person=a, related=a)
        PersonRelation.objects.create(person=a, related=b)
        ref = AcademicReference.objects.create(authors="BROWN, Peter", title="Santo Agostinho: uma biografia")
        PersonReference.objects.create(person=a, reference=ref)
        with self.assertRaises(ProtectedError):
            ref.delete()
        a.period = self.period
        a.save()
        with self.assertRaises(ProtectedError):
            self.period.delete()

    def test_people_ads_are_created_disabled(self):
        from .ad_positions import ensure_module_positions
        home = AdPlacement.objects.get(key="home-01")
        AdPlacement.objects.filter(pk=home.pk).update(active=True, label="Editado")
        before = AdPlacement.objects.count()
        created = ensure_module_positions()  # Etapa B acrescentou events-01..03 ao mesmo catálogo
        self.assertTrue({"characters-01", "characters-02", "characters-03"} <= set(created))
        self.assertEqual(ensure_module_positions(), [])  # idempotente
        ads = AdPlacement.objects.filter(key__startswith="characters-")
        self.assertEqual((ads.count(), AdPlacement.objects.count()), (3, before + len(created)))
        self.assertFalse(ads.filter(active=True).exists())
        home.refresh_from_db()
        self.assertEqual((home.active, home.label), (True, "Editado"))  # posições existentes não são alteradas


class PersonAdminTests(PeopleBase):
    def payload(self, **kw):
        data = {"name": "Martinho Lutero", "summary": "Reformador alemão.", "biography": "<p>Bio</p>", "period": self.period.pk, "areas": [self.area.pk],
                "birth_year": 1483, "birth_month": 11, "birth_day": 10, "birth_precision": "day", "death_year": 1546, "death_month": 2, "death_day": 18, "death_precision": "day"}
        data.update(kw)
        return data

    def test_create_is_draft_with_generated_slug_and_audit(self):
        r = self.admin.post("/api/admin/people/", self.payload(status="published"), format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["status"], "draft")
        self.assertEqual(r.json()["slug"], "martinho-lutero")
        self.assertEqual(r.json()["dates"]["birth"]["label"], "10 de novembro de 1483")
        self.assertTrue(LogEntry.objects.filter(object_id=str(r.json()["id"])).exists())

    def test_date_validation_is_authoritative(self):
        for bad, field in [({"birth_year": 0}, "birth_year"), ({"birth_day": 31, "birth_month": 2}, "birth_day"), ({"death_year": 1400, "death_month": None, "death_day": None, "death_precision": "year"}, "death_year")]:
            r = self.admin.post("/api/admin/people/", self.payload(**bad), format="json")
            self.assertEqual(r.status_code, 400, bad)
            self.assertIn(field, r.json())

    def test_publish_flow_and_published_edit_rules(self):
        pid = self.admin.post("/api/admin/people/", self.payload(biography=""), format="json").json()["id"]
        self.assertEqual(self.admin.post(f"/api/admin/people/{pid}/publish/").status_code, 400)  # biografia obrigatória
        self.admin.patch(f"/api/admin/people/{pid}/", {"biography": "<p>Bio completa</p>"}, format="json")
        r = self.admin.post(f"/api/admin/people/{pid}/publish/")
        self.assertEqual(r.json()["status"], "published")
        self.assertIsNotNone(r.json()["published_at"])
        r = self.admin.patch(f"/api/admin/people/{pid}/", {"summary": "Novo"}, format="json")
        self.assertEqual(r.json()["code"], "confirmation_required")
        self.assertEqual(self.admin.patch(f"/api/admin/people/{pid}/", {"summary": "Novo"}, format="json", HTTP_X_CLIENT_ACTIVITY="background").json()["code"], "autosave_not_allowed")
        self.assertEqual(self.admin.patch(f"/api/admin/people/{pid}/", {"summary": "Novo"}, format="json", **CONFIRM).status_code, 200)
        self.assertEqual(self.admin.delete(f"/api/admin/people/{pid}/").json()["code"], "unpublish_first")
        self.admin.post(f"/api/admin/people/{pid}/unpublish/")
        self.assertEqual(self.admin.delete(f"/api/admin/people/{pid}/").status_code, 204)

    def test_edit_conflict_and_revisions(self):
        data = self.admin.post("/api/admin/people/", self.payload(), format="json").json()
        pid, stamp = data["id"], data["updated_at"]
        self.assertEqual(self.admin.patch(f"/api/admin/people/{pid}/", {"biography": "<p>V2</p>", "expected_updated_at": stamp}, format="json").status_code, 200)
        self.assertEqual(self.admin.patch(f"/api/admin/people/{pid}/", {"biography": "<p>V3</p>", "expected_updated_at": stamp}, format="json").json()["code"], "edit_conflict")
        revs = self.admin.get(f"/api/admin/people/{pid}/revisions/").json()
        self.assertEqual(len(revs), 1)
        self.admin.post(f"/api/admin/people/{pid}/revisions/{revs[0]['id']}/restore/")
        self.assertEqual(Person.objects.get(pk=pid).biography, "<p>Bio</p>")

    def test_editor_and_publisher_permissions(self):
        editor = self.client_for(self.staff("Editor"))
        publisher = self.client_for(self.staff("Publicador", email="pub@example.com"))
        pid = editor.post("/api/admin/people/", self.payload(), format="json").json()["id"]
        self.assertEqual(editor.patch(f"/api/admin/people/{pid}/", {"summary": "Rascunho editado"}, format="json").status_code, 200)
        self.assertEqual(editor.post(f"/api/admin/people/{pid}/publish/").status_code, 403)
        self.assertEqual(publisher.post(f"/api/admin/people/{pid}/publish/").status_code, 200)
        self.assertEqual(editor.patch(f"/api/admin/people/{pid}/", {"summary": "X"}, format="json", **CONFIRM).status_code, 403)  # publicado: só quem publica
        self.assertEqual(publisher.patch(f"/api/admin/people/{pid}/", {"summary": "X"}, format="json", **CONFIRM).status_code, 200)
        self.assertEqual(publisher.post(f"/api/admin/people/{pid}/unpublish/").status_code, 200)
        for client in (editor, publisher):  # exclusão definitiva: só administrador
            self.assertEqual(client.delete(f"/api/admin/people/{pid}/").status_code, 403)
            self.assertEqual(client.post("/api/admin/periods/", {"name": "Reforma"}, format="json").status_code, 403)
            self.assertEqual(client.post("/api/admin/references/", {"authors": "A", "title": "B"}, format="json").status_code, 403)
            self.assertEqual(client.post("/api/admin/books/", {"title": "T", "author": "A", "short_description": "x", "affiliate_url": "https://x.test/a"}, format="json").status_code, 403)
            self.assertEqual(client.get("/api/admin/lookup/references/?q=").status_code, 200)  # associa fontes existentes
        reader = self.client_for(self.staff("Moderador", email="mod@example.com"))
        self.assertEqual(reader.get("/api/admin/people/").status_code, 403)

    def test_relations_replace_order_dedupe_self_and_roles(self):
        lutero = person(name="Martinho Lutero", slug="lutero")
        calvino = person(name="João Calvino", slug="calvino")
        book = Book.objects.create(title="Livro", author="Autor", slug="livro", short_description="x", affiliate_url="https://x.test/a")
        ref = AcademicReference.objects.create(authors="BAINTON, Roland", title="Cativo à Palavra", year="1950")
        base = f"/api/admin/people/{lutero.pk}/relations"
        self.assertEqual(self.admin.put(f"{base}/people/", {"items": [{"target": lutero.pk}]}, format="json").status_code, 400)
        r = self.admin.put(f"{base}/people/", {"items": [{"target": calvino.pk, "note": "contemporâneo"}, {"target": calvino.pk}]}, format="json")
        self.assertEqual([row["target"]["title"] for row in r.json()], ["João Calvino"])
        self.admin.put(f"{base}/books/", {"items": [{"target": book.pk}]}, format="json")
        r = self.admin.put(f"{base}/references/", {"items": [{"target": ref.pk, "role": "cited", "locator": "p. 45"}, {"target": ref.pk, "role": "further"}]}, format="json")
        self.assertEqual(len(r.json()), 2)
        self.assertEqual(self.admin.put(f"{base}/references/", {"items": [{"target": ref.pk, "role": "invalido"}]}, format="json").status_code, 400)
        self.assertEqual(self.admin.put(f"{base}/books/", {"items": [{"target": 999}]}, format="json").status_code, 400)
        self.assertEqual(PersonBook.objects.filter(person=lutero).count(), 1)
        self.assertEqual(self.admin.delete(f"/api/admin/people/{calvino.pk}/").json()["code"], "in_use")  # Lutero aponta para Calvino

    def test_lookup_ignores_accents(self):
        person(name="Tomás de Aquino", slug="tomas")
        rows = self.admin.get("/api/admin/lookup/people/?q=TOMAS").json()
        self.assertEqual([r["title"] for r in rows], ["Tomás de Aquino"])
        self.assertEqual(self.admin.get("/api/admin/lookup/inexistente/").status_code, 404)


class PersonPublicTests(PeopleBase):
    def test_list_only_published_with_filters_search_order_and_pagination(self):
        a = person(status="published", period=self.period, featured=True)
        a.areas.add(self.area)
        person(name="Tomás de Aquino", slug="tomas", status="published")
        person(name="Rascunho", slug="rascunho")
        data = self.client.get("/api/people/").json()
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["results"][0]["name"], "Agostinho de Hipona")  # destaque primeiro
        self.assertEqual(self.client.get("/api/people/?q=tomas").json()["count"], 1)
        self.assertEqual(self.client.get("/api/people/?periodo=antiguidade-tardia").json()["count"], 1)
        self.assertEqual(self.client.get("/api/people/?area=teologia").json()["count"], 1)
        self.assertEqual([r["name"] for r in self.client.get("/api/people/?ordem=alfabetica").json()["results"]], ["Agostinho de Hipona", "Tomás de Aquino"])
        self.assertEqual(len(self.client.get("/api/people/?page_size=1").json()["results"]), 1)
        self.assertEqual(self.client.get("/api/people/rascunho/").status_code, 404)
        periods = self.client.get("/api/periods/").json()
        self.assertEqual(periods[0]["people_count"], 1)

    def test_detail_relations_exclude_drafts_and_inactive_books(self):
        a = person(status="published")
        draft = person(name="Rascunho", slug="rascunho")
        pub = person(name="Tomás de Aquino", slug="tomas", status="published")
        PersonRelation.objects.create(person=a, related=draft, order=0)
        PersonRelation.objects.create(person=a, related=pub, order=1)
        Article.objects.create(theme=self.theme, title="Publicado", slug="pub", excerpt="R", content="<p>x</p>", status="published")
        Article.objects.create(theme=self.theme, title="Rascunho", slug="rasc", excerpt="R", content="<p>x</p>")
        for art in Article.objects.all():
            a.article_links.create(article=art)
        inactive = Book.objects.create(title="Inativo", author="A", slug="inativo", short_description="x", affiliate_url="https://x.test/a", active=False)
        PersonBook.objects.create(person=a, book=inactive)
        ref = AcademicReference.objects.create(authors="BROWN, Peter", title="Santo Agostinho", publisher="Record", place="Rio de Janeiro", year="2005")
        PersonReference.objects.create(person=a, reference=ref, role="cited", locator="12")
        with self.assertNumQueries(10):  # +1 na Etapa B: eventos publicados; +1 na Etapa E: documentos relacionados
            data = self.client.get("/api/people/agostinho/").json()
        self.assertEqual([p["name"] for p in data["people"]], ["Tomás de Aquino"])
        self.assertEqual([x["title"] for x in data["articles"]], ["Publicado"])
        self.assertEqual(data["books"], [])
        self.assertEqual(data["references"]["cited"][0]["text"], "BROWN, Peter. Santo Agostinho. Rio de Janeiro: Record, 2005. p. 12.")
