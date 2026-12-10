"""Glossário (Etapa D, migration 0015): modelagem, ordem alfabética do português e A–Z sem acentos, pesquisa por sinônimos,
filtros, paginação, ciclo editorial e permissões, relações (só o publicado), fontes e leituras, integridade, Home e publicidade."""
from django.db import IntegrityError, transaction
from django.db.migrations.loader import MigrationLoader
from django.db.migrations.operations import CreateModel

from .models import (
    AcademicReference, AdPlacement, Article, Book, GlossaryArticle, GlossaryBook, GlossaryPerson, GlossaryReference, GlossaryRelation, GlossaryTerm,
)
from .test_events import event
from .test_people import CONFIRM, PeopleBase, person

URL = "/api/glossary/"
ADMIN = "/api/admin/glossary/"


def term(name, slug=None, **kw):
    data = dict(term=name, slug=slug or name.lower().replace(" ", "-"), summary=f"Definição de {name}.")
    data.update(kw)
    return GlossaryTerm.objects.create(**data)


def names(data):
    return [r["term"] for r in data["results"]]


class GlossaryTests(PeopleBase):
    def test_migration_0015_is_purely_additive(self):
        migration = MigrationLoader(None, ignore_no_migrations=True).get_migration("articles", "0015_encyclopedia_glossary")
        self.assertEqual(migration.dependencies, [("articles", "0014_encyclopedia_timeline")])
        creates = [op for op in migration.operations if isinstance(op, CreateModel)]
        self.assertEqual(len(creates), 8)
        self.assertTrue(all(type(op).__name__ in {"CreateModel", "AddIndex", "AddConstraint"} for op in migration.operations))

    def test_alphabetical_order_initials_and_search_ignore_accents(self):
        for name, extra in (("Ética", {}), ("Êxodo", {}), ("Ágape", {"synonyms": "Amor fraterno\nCaridade"}), ("Agostinianismo", {}), ("Exegese", {"alternative_names": "Interpretação crítica"})):
            term(name, slug=name.lower().replace("á", "a").replace("ê", "e").replace("é", "e"), status="published", **extra)
        term("Rascunho", status="draft")
        self.assertEqual(names(self.client.get(URL).json()), ["Ágape", "Agostinianismo", "Ética", "Exegese", "Êxodo"])
        self.assertEqual(names(self.client.get(f"{URL}?letra=a").json()), ["Ágape", "Agostinianismo"])
        self.assertEqual(names(self.client.get(f"{URL}?letra=E").json()), ["Ética", "Exegese", "Êxodo"])
        self.assertEqual(names(self.client.get(f"{URL}?q=CARIDADE").json()), ["Ágape"])  # sinônimo
        self.assertEqual(names(self.client.get(f"{URL}?q=interpretacao critica").json()), ["Exegese"])  # nome alternativo, sem acento
        self.assertEqual(names(self.client.get(f"{URL}?q=agape").json()), ["Ágape"])
        index = self.client.get(f"{URL}index/").json()
        letters = {x["letter"]: x["count"] for x in index["letters"]}
        self.assertEqual((letters["A"], letters["E"], letters["B"], index["total"]), (2, 3, 0, 5))  # rascunho fora
        self.assertEqual(len(index["letters"]), 26)
        self.assertEqual({x["letter"]: x["count"] for x in self.client.get(f"{URL}index/?q=exodo").json()["letters"]}["E"], 1)

    def test_filters_featured_pagination_and_published_only(self):
        other = self.area.__class__.objects.create(name="Filosofia", slug="filosofia")
        a = term("Hermenêutica", slug="hermeneutica", status="published", featured=True, period=self.period)
        a.areas.add(self.area)
        b = term("Logos", status="published")
        b.areas.add(other)
        self.assertEqual(names(self.client.get(f"{URL}?area=teologia").json()), ["Hermenêutica"])
        self.assertEqual(names(self.client.get(f"{URL}?periodo=antiguidade-tardia").json()), ["Hermenêutica"])
        self.assertEqual(names(self.client.get(f"{URL}?destaque=1").json()), ["Hermenêutica"])
        index = self.client.get(f"{URL}index/").json()
        self.assertEqual(index["featured"]["term"], "Hermenêutica")
        self.assertEqual([(x["slug"], x["count"]) for x in index["areas"]], [("filosofia", 1), ("teologia", 1)])  # ordem do cadastro, depois nome
        for i in range(14):
            term(f"Termo {i:02d}", slug=f"termo-{i}", status="published")
        p1, p2 = self.client.get(f"{URL}?page_size=12").json(), self.client.get(f"{URL}?page_size=12&page=2").json()
        self.assertEqual(p1["count"], 16)
        self.assertEqual(len(set(names(p1)) | set(names(p2))), 16)
        self.assertEqual(self.client.get(f"{URL}rascunho/").status_code, 404)
        term("Oculto", status="draft")
        self.assertEqual(self.client.get(f"{URL}oculto/").status_code, 404)

    def test_detail_relations_show_only_published_and_split_sources_from_books(self):
        h = term("Hermenêutica", slug="hermeneutica", status="published", explanation="<p>Texto</p>", etymology="")
        ex, oculto = term("Exegese", status="published"), term("Oculto")
        GlossaryRelation.objects.create(term=h, related=ex)
        GlossaryRelation.objects.create(term=h, related=oculto)
        GlossaryRelation.objects.create(term=term("Patrística", slug="patristica", status="published"), related=h)  # sentido inverso
        art = Article.objects.create(theme=self.theme, title="Interpretação", slug="interp", excerpt="R", content="<p>x</p>", status="published")
        GlossaryArticle.objects.create(term=h, article=art, note="estudo")
        GlossaryArticle.objects.create(term=h, article=Article.objects.create(theme=self.theme, title="Rasc", slug="rasc", excerpt="R", content="<p>x</p>"))
        GlossaryPerson.objects.create(term=h, person=person(status="published"))
        GlossaryPerson.objects.create(term=h, person=person(slug="p2", name="Rascunho"))
        book = Book.objects.create(title="Livro", author="A", slug="livro", short_description="x", affiliate_url="https://x.test/a")
        GlossaryBook.objects.create(term=h, book=book)
        ref = AcademicReference.objects.create(kind="book", authors="AUTOR, A.", title="Obra consultada", year="2001")
        GlossaryReference.objects.create(term=h, reference=ref, role="cited", locator="p. 12", note="cap. 1")
        GlossaryReference.objects.create(term=h, reference=ref, role="further")
        d = self.client.get(f"{URL}hermeneutica/").json()
        self.assertEqual([t["term"] for t in d["terms"]], ["Exegese", "Patrística"])
        self.assertEqual([a["url"] for a in d["articles"]], ["/artigos/interp"])
        self.assertEqual([p["name"] for p in d["people"]], ["Agostinho de Hipona"])
        self.assertEqual([b["title"] for b in d["books"]], ["Livro"])
        self.assertIn("p. 12", d["references"]["cited"][0]["text"])
        self.assertEqual(d["references"]["cited"][0]["note"], "cap. 1")
        self.assertEqual(len(d["references"]["further"]), 1)  # a mesma obra pode ser citada e recomendada
        self.assertEqual((d["etymology"], d["image_kind"]), ("", "conceptual"))  # campos opcionais ficam vazios
        self.assertEqual(self.client.get(f"{URL}index/").json()["featured"], None)

    def test_editorial_cycle_permissions_and_versions(self):
        editor = self.client_for(self.staff("Editor"))
        publisher = self.client_for(self.staff("Publicador", email="pub@example.com"))
        r = editor.post(ADMIN, {"term": "Ágape", "summary": "Amor.", "synonyms": "Caridade", "areas": [self.area.pk], "status": "published"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        tid, body = r.json()["id"], r.json()
        self.assertEqual((body["status"], body["slug"], body["initial"]), ("draft", "agape", "A"))  # sempre rascunho
        self.assertEqual(editor.post(ADMIN, {"term": "agape", "summary": "x"}, format="json").status_code, 400)  # mesmo termo
        self.assertEqual(editor.patch(f"{ADMIN}{tid}/", {"explanation": "<p onclick='x()'>Texto</p>"}, format="json").status_code, 200)
        self.assertNotIn("onclick", GlossaryTerm.objects.get(pk=tid).explanation)
        self.assertEqual(editor.post(f"{ADMIN}{tid}/publish/").status_code, 403)
        self.assertEqual(publisher.post(f"{ADMIN}{tid}/publish/").status_code, 200)
        self.assertEqual(self.client.get(f"{URL}agape/").status_code, 200)
        self.assertEqual(publisher.patch(f"{ADMIN}{tid}/", {"summary": "Novo"}, format="json").json()["code"], "confirmation_required")
        self.assertEqual(publisher.patch(f"{ADMIN}{tid}/", {"summary": "Novo"}, format="json", HTTP_X_CLIENT_ACTIVITY="background").json()["code"], "autosave_not_allowed")
        self.assertEqual(publisher.patch(f"{ADMIN}{tid}/", {"summary": "Amor fraterno."}, format="json", **CONFIRM).status_code, 200)
        self.assertEqual(editor.patch(f"{ADMIN}{tid}/", {"summary": "X"}, format="json", **CONFIRM).status_code, 403)
        self.assertGreaterEqual(len(self.admin.get(f"{ADMIN}{tid}/revisions/").json()), 1)
        for client in (editor, publisher):
            self.assertEqual(client.delete(f"{ADMIN}{tid}/").status_code, 403)
        self.assertEqual(self.admin.delete(f"{ADMIN}{tid}/").json()["code"], "unpublish_first")
        self.assertEqual(publisher.post(f"{ADMIN}{tid}/unpublish/").status_code, 200)
        self.assertEqual(self.client.get(f"{URL}agape/").status_code, 404)  # despublicado sai do site
        self.assertEqual(self.admin.delete(f"{ADMIN}{tid}/").status_code, 204)
        reader = self.client_for(self.staff("Moderador", email="mod@example.com"))
        self.assertEqual(reader.get(ADMIN).status_code, 403)
        self.assertTrue(editor.get("/api/admin/session/").json()["modules"]["glossary"])
        r = editor.post(f"{ADMIN}preview/", {"term": "Prévia", "summary": "S", "etymology": "<p>gr.</p>"}, format="json")
        self.assertEqual((r.status_code, r.json()["etymology"]), (200, "<p>gr.</p>"))
        self.assertFalse(GlossaryTerm.objects.filter(term="Prévia").exists())  # pré-visualização não grava
        self.assertEqual(publisher.post(f"{ADMIN}{term('Vazio', summary='').pk}/publish/").json()["code"], "incomplete")

    def test_relations_dedupe_self_and_referential_integrity(self):
        h, ex = term("Hermenêutica", slug="hermeneutica"), term("Exegese")
        base = f"{ADMIN}{h.pk}/relations"
        self.assertEqual(self.admin.put(f"{base}/terms/", {"items": [{"target": h.pk}]}, format="json").status_code, 400)  # autorrelação
        r = self.admin.put(f"{base}/terms/", {"items": [{"target": ex.pk, "note": "método"}, {"target": ex.pk}]}, format="json")
        self.assertEqual((r.status_code, len(r.json()), r.json()[0]["note"]), (200, 1, "método"))
        ref = AcademicReference.objects.create(kind="book", authors="AUTOR, A.", title="Obra", year="2001")
        r = self.admin.put(f"{base}/references/", {"items": [{"target": ref.pk, "role": "cited", "locator": "p. 3"}, {"target": ref.pk, "role": "further"}]}, format="json")
        self.assertEqual(len(r.json()), 2)
        p, ev = person(), event()
        self.admin.put(f"{base}/people/", {"items": [{"target": p.pk}]}, format="json")
        self.admin.put(f"{base}/events/", {"items": [{"target": ev.pk}]}, format="json")
        self.assertEqual(self.admin.delete(f"/api/admin/people/{p.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.delete(f"/api/admin/events/{ev.pk}/").json()["code"], "in_use")
        self.assertEqual(self.admin.delete(f"{ADMIN}{ex.pk}/").json()["code"], "in_use")  # outro termo aponta para ele
        self.assertEqual(self.admin.get(f"/api/admin/references/{ref.pk}/").json()["usage"], 2)
        with transaction.atomic(), self.assertRaises(IntegrityError):
            GlossaryRelation.objects.create(term=h, related=h)
        found = self.admin.get("/api/admin/lookup/glossary/?q=exeg").json()
        self.assertEqual([x["title"] for x in found], ["Exegese"])

    def test_home_feed_and_ad_catalog(self):
        self.assertEqual(self.client.get(f"{URL}index/").json()["total"], 0)  # a Home oculta a seção sem conceitos publicados
        term("Logos", status="published")
        self.assertEqual(self.client.get(f"{URL}index/").json()["total"], 1)
        from .ad_positions import ensure_module_positions
        ensure_module_positions()
        before = AdPlacement.objects.count()
        self.assertEqual(ensure_module_positions(), [])
        self.assertFalse(AdPlacement.objects.get(key="glossary-01").active)
        self.assertEqual(AdPlacement.objects.count(), before)
