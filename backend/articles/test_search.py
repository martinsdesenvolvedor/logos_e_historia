"""Pesquisa integrada (Etapa F, migration 0017): índice derivado, três níveis de pesquisa, relevância, filtros, contagens,
paginação, sugestões, sincronização (publicação, despublicação, exclusão, relações, direitos, livros, marcos), segurança
e o exemplo funcional “Martinho Lutero” — tudo com registros fictícios isolados do teste."""
from datetime import date, timedelta
from unittest import skipUnless

from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.db.migrations.loader import MigrationLoader
from django.utils import timezone

from .models import (
    AcademicReference, Article, Book, Category, DocumentPerson, EventPerson, GlossaryPerson, HistoricalDocument, PersonBook, PersonReference,
    PersonTheme, SearchDocument, SearchIndexRun, Theme, TimelineEntry,
)
from .test_documents import DocumentBase, doc, rights
from .test_editorial import make_article
from .test_events import event
from .test_glossary import term
from .test_people import CONFIRM, person

URL = "/api/search/"


def kinds(body):
    return [r["kind"] for r in body["results"]]


def by_kind(body):
    out = {}
    for r in body["results"]:
        out.setdefault(r["kind"], []).append(r)
    return out


class SearchBase(DocumentBase):
    def setUp(self):
        super().setUp()
        cache.clear()  # limite de frequência por teste
        self.hist = Category.objects.create(name="História da Igreja", slug="historia-da-igreja")
        self.reforma = Theme.objects.create(category=self.hist, name="Reforma Protestante", slug="reforma-protestante")

    def search(self, q="", **params):
        r = self.client.get(URL, {"q": q, **params})
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def lutero_world(self):
        """Exemplo obrigatório (§5) com registros fictícios: nada disto existe no banco do ensaio."""
        p = person(name="Martinho Lutero", slug="martinho-lutero", alternative_names="Martin Luther", summary="Reformador alemão.",
                   status="published", period=self.period, birth_year=1483, birth_precision="year")
        p.areas.add(self.area)
        art = make_article(self.reforma, title="As 95 teses", slug="as-95-teses", content="<p>Em 1517, Martinho Lutero afixou as teses.</p>")
        make_article(self.reforma, status="draft", title="Rascunho sobre Lutero", slug="rascunho-lutero", content="<p>Martinho Lutero (rascunho)</p>")
        worms = event(title="Dieta de Worms", slug="dieta-de-worms", start_year=1521, status="published")
        EventPerson.objects.create(event=worms, person=p)
        TimelineEntry.objects.create(kind="birth", person=p, status="published")
        just = term("Justificação pela fé", slug="justificacao", status="published")
        GlossaryPerson.objects.create(term=just, person=p)
        teses = doc("Noventa e cinco teses", slug="noventa-e-cinco-teses", doc_type=self.carta, author_person=p, status="published",
                    original_language="Latim", start_year=1517, start_precision="year", commentary="<p>Comentário editorial.</p>")
        own = Book.objects.create(title="Do cativeiro babilônico da Igreja", author="LUTERO, Martinho", slug="cativeiro", short_description="Obra.", affiliate_url="https://x.test/1")
        about = Book.objects.create(title="Biografia de um reformador", author="Autor Fictício", slug="biografia", short_description="Vida.", affiliate_url="https://x.test/2")
        PersonBook.objects.create(person=p, book=about)
        ref = AcademicReference.objects.create(kind="book", authors="FICTÍCIO, Autor", title="Estudos sobre a Reforma", year="2001", notes="nota interna sigilosa")
        PersonReference.objects.create(person=p, reference=ref)
        PersonTheme.objects.create(person=p, theme=self.reforma)
        return dict(person=p, article=art, event=worms, term=just, doc=teses, own=own, about=about, ref=ref)


class SearchTests(SearchBase):
    def test_migration_0017_is_additive_and_keeps_pg_trgm_extension_on_reverse(self):
        migration = MigrationLoader(None, ignore_no_migrations=True).get_migration("articles", "0017_search_index")
        self.assertIn(("articles", "0016_encyclopedia_documents"), migration.dependencies)
        self.assertTrue(all(dep[0] in ("articles", "auth", "__setting__") or dep[1] == "__first__" for dep in migration.dependencies))
        self.assertEqual([type(op).__name__ for op in migration.operations], ["CreateModel", "CreateModel", "RunPython"])
        from importlib import import_module
        source = open(import_module(migration.__module__).__file__, encoding="utf-8").read()
        self.assertNotIn("DROP EXTENSION", source)  # extensão compartilhada preservada na reversão

    def test_martinho_lutero_finds_every_related_public_module(self):
        w = self.lutero_world()
        body = self.search("Martinho Lutero")
        found = by_kind(body)
        self.assertEqual(body["results"][0]["title"], "Martinho Lutero")  # nome principal exato primeiro
        self.assertEqual(set(found), {"person", "article", "event", "timeline", "term", "document", "book", "reference", "theme"})
        self.assertEqual({b["title"] for b in found["book"]}, {"Do cativeiro babilônico da Igreja", "Biografia de um reformador"})
        self.assertNotIn("Rascunho sobre Lutero", [r["title"] for r in body["results"]])  # rascunho nunca
        self.assertEqual(found["event"][0]["via"], "relacionamento")
        self.assertEqual(found["event"][0]["associations"], ["Martinho Lutero"])
        self.assertEqual(found["article"][0]["via"], "direto")
        self.assertIn(["Martinho Lutero", True], found["article"][0]["snippet"])  # trecho com a expressão destacada
        self.assertEqual(found["reference"][0]["url"], "/personagens/martinho-lutero")  # sem página própria: leva ao uso público
        self.assertEqual(found["timeline"][0]["url"], "/linha-do-tempo?foco=personagem-martinho-lutero")
        self.assertEqual(len({(r["kind"], r["title"]) for r in body["results"]}), len(body["results"]))  # sem duplicidade
        self.assertEqual(body["count"], sum(t["count"] for t in body["tabs"]))
        self.assertEqual({t["slug"]: t["count"] for t in body["tabs"]}["livros"], 2)
        reforma = self.search("reforma")
        self.assertIn("category", kinds(reforma))  # categoria pertinente (por associação com o tema)
        self.assertNotIn("nota interna", str(self.search("sigilosa")))  # observações internas não são indexadas
        self.assertEqual(self.search("sigilosa")["count"], 0)
        self.assertEqual(w["doc"].author_person.name, "Martinho Lutero")

    def test_accents_case_alternative_names_synonyms_and_phrases(self):
        term("Ágape", slug="agape", synonyms="Caridade", status="published")
        person(name="João Calvino", slug="joao-calvino", alternative_names="Jean Calvin", status="published")
        for q, title in (("agape", "Ágape"), ("ÁGAPE", "Ágape"), ("caridade", "Ágape"), ("Joao Calvino", "João Calvino"),
                         ("joão calvino", "João Calvino"), ("jean calvin", "João Calvino"), ('"joao calvino"', "João Calvino")):
            self.assertEqual(self.search(q)["results"][0]["title"], title, q)
        self.assertEqual(self.search('"calvino joao"')["count"], 0)  # expressão entre aspas respeita a ordem
        self.assertEqual(self.search("x")["count"], 0)  # termos de uma letra não geram resultados excessivos

    @skipUnless(connection.vendor == "postgresql", "tolerância a erros usa pg_trgm (PostgreSQL)")
    def test_typo_tolerance_is_moderate_and_flagged(self):
        person(name="João Calvino", slug="joao-calvino", status="published")
        body = self.search("Joao Calvno")
        self.assertEqual((body["approximate"], body["results"][0]["title"], body["results"][0]["via"]), (True, "João Calvino", "aproximado"))
        self.assertEqual(self.search("zzzqqq")["count"], 0)

    def test_relevance_title_before_full_text_and_module_size_does_not_win(self):
        make_article(self.reforma, title="Notas diversas", slug="notas", content="<p>" + "texto longo " * 400 + "predestinação</p>")
        term("Predestinação", slug="predestinacao", status="published")
        body = self.search("predestinação")
        self.assertEqual([r["title"] for r in body["results"]], ["Predestinação", "Notas diversas"])

    def test_filters_combined_counts_orders_and_stable_pagination(self):
        self.lutero_world()
        for i in range(23):
            make_article(self.reforma, title=f"Reforma estudo {i:02d}", slug=f"reforma-estudo-{i}", content="<p>reforma</p>",
                         published_at=timezone.now() - timedelta(days=i))
        all_ = self.search("reforma", tipo="artigos", por_pagina=10)
        self.assertEqual((all_["count"], all_["pages"]), (24, 3))  # 23 + “As 95 teses” (por associação ao tema Reforma Protestante)
        self.assertEqual(all_["results"][-1]["via"], "direto")
        seen = [r["title"] for page in (1, 2, 3) for r in self.search("reforma", tipo="artigos", por_pagina=10, pagina=page)["results"]]
        self.assertEqual(len(seen), 24)
        self.assertEqual(len(set(seen)), 24)  # paginação estável, sem repetição
        self.assertEqual(seen[-1], "As 95 teses")  # por associação, depois das correspondências diretas
        self.assertEqual(self.search("reforma", tipo="artigos", ordem="recentes")["results"][0]["title"], "Reforma estudo 00")
        self.assertEqual(self.search("reforma", tipo="artigos", ordem="za")["results"][0]["title"], "Reforma estudo 22")
        chrono = self.search("teses", ordem="cronologica")["results"]
        self.assertEqual([r["title"] for r in chrono[:2]], ["Martinho Lutero", "Noventa e cinco teses"])  # 1483 (associação), 1517
        self.assertEqual(chrono[-1]["date"], "")  # sem datação: ao final, sem data inventada
        lutero = self.search("lutero")
        self.assertEqual({c["slug"]: c["count"] for c in lutero["facets"]["centuries"]}, {"15": 2, "16": 2})
        self.assertEqual(self.search("lutero", seculo="16")["count"], 2)
        self.assertEqual(self.search("lutero", ano_de="1500", ano_ate="1520")["count"], 1)
        self.assertEqual(self.search("lutero", periodo=self.period.slug)["count"], 2)  # personagem + marco
        self.assertEqual(self.search("lutero", area=self.area.slug, tipo="personagens")["count"], 1)
        self.assertEqual(self.search("lutero", tipo_documento="carta")["results"][0]["title"], "Noventa e cinco teses")
        self.assertEqual(self.search("lutero", idioma="latim")["count"], 1)
        self.assertEqual(self.search("teses", autor="martinho lutero")["count"], 1)
        self.assertEqual(self.search("lutero", tema="reforma-protestante", categoria="historia-da-igreja")["count"],
                         self.search("lutero", tema="reforma-protestante")["count"])
        self.assertEqual(self.search("lutero", publicado_de=(date.today() + timedelta(days=1)).isoformat())["count"], 0)
        self.assertEqual(self.search("lutero", disponibilidade="comentado")["count"], 1)
        self.assertEqual(self.search("lutero", tipo="livros")["facets"]["periods"], [])  # filtros só com opções reais
        filtered = self.search("lutero", seculo="16")["facets"]
        self.assertEqual({c["slug"]: c["count"] for c in filtered["centuries"]}, {"15": 2, "16": 2})  # o próprio grupo continua com todas as opções
        self.assertTrue(lutero["facets"]["has_author"])
        self.assertTrue(lutero["facets"]["has_published"])
        self.assertFalse(self.search("lutero", tipo="eventos")["facets"]["has_author"])

    def test_suggestions_identify_type_and_respect_publication(self):
        self.lutero_world()
        r = self.client.get(f"{URL}suggest/", {"q": "lute"})
        rows = r.json()["results"]
        self.assertLessEqual(len(rows), 8)
        self.assertEqual((rows[0]["title"], rows[0]["kind_label"]), ("Martinho Lutero", "Personagem"))
        self.assertNotIn("Rascunho sobre Lutero", str(rows))
        self.assertEqual(self.client.get(f"{URL}suggest/", {"q": "l"}).json()["results"], [])

    def test_sync_publication_unpublication_deletion_rename_relations_books_rights_and_timeline(self):
        w = self.lutero_world()
        p = w["person"]
        self.assertEqual(self.admin.post(f"/api/admin/people/{p.pk}/unpublish/").status_code, 200)
        body = self.search("Martinho Lutero")
        self.assertNotIn("person", kinds(body))
        self.assertNotIn("timeline", kinds(body))  # marco depende do registro original publicado
        self.assertNotIn("event", kinds(body))  # a associação some com o personagem despublicado
        self.assertNotIn("reference", kinds(body))  # a fonte só era usada nele
        self.assertEqual(self.admin.post(f"/api/admin/people/{p.pk}/publish/").status_code, 200)
        self.assertIn("event", kinds(self.search("Martinho Lutero")))
        r = self.admin.put(f"/api/admin/events/{w['event'].pk}/relations/people/", {"items": []}, format="json", **CONFIRM)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertNotIn("event", kinds(self.search("Martinho Lutero")))  # relação retirada
        w["article"].title = "As noventa e cinco teses de Wittenberg"
        w["article"].save()
        self.assertEqual(self.search("wittenberg")["results"][0]["url"], "/artigos/as-95-teses")
        w["article"].delete()
        self.assertEqual(self.search("wittenberg")["count"], 0)
        w["own"].active = False
        w["own"].save()
        self.assertNotIn("Do cativeiro babilônico da Igreja", str(self.search("cativeiro")))
        TimelineEntry.objects.filter(person=p).first().delete()
        self.assertNotIn("timeline", kinds(self.search("Martinho Lutero")))
        d = w["doc"]
        d.translation, d.translation_kind, d.translation_author = "<p>misericórdia divina</p>", "modern", "Tradutor"
        for k, v in rights("translation", "own").items():
            setattr(d, k, v)
        d.save()
        self.assertEqual(self.search("misericórdia")["count"], 1)
        d.translation_rights = "restricted"  # revogação de direitos: a tradução sai da pesquisa
        d.save()
        self.assertEqual(self.search("misericórdia")["count"], 0)
        HistoricalDocument.objects.filter(pk=d.pk).update(status="draft")  # gravação sem sinais: prevalece o original
        self.assertNotIn("Noventa e cinco teses", str(self.search("Noventa e cinco teses")["results"]))
        self.assertFalse(SearchDocument.objects.filter(kind="document", object_id=d.pk).exists())

    def test_security_limits_injection_and_private_content(self):
        w = self.lutero_world()
        AcademicReference.objects.create(kind="book", authors="OCULTO, Autor", title="Fonte sem uso público")
        self.assertEqual(self.search("fonte sem uso")["count"], 0)  # referência interna/sem uso público
        self.assertEqual(self.search("'; DROP TABLE articles_article; --")["count"], 0)
        self.assertEqual(self.search("(.*)[a-z]+")["count"], 0)  # texto do usuário não vira expressão regular
        long = self.search("lutero " * 100)
        self.assertLessEqual(len(long["query"]), 120)
        d = w["doc"]
        d.transcription = "<p>palimpsesto secreto</p>"
        d.transcription_author = "X"
        d.save()
        self.assertEqual(self.search("palimpsesto")["count"], 0)  # transcrição sem direitos verificados
        self.assertEqual(self.client.get(URL, {"q": "lutero", "por_pagina": 500}).json()["page_size"], 20)
        self.assertNotIn("Rascunho", str(self.client.get(URL, {"q": "rascunho"}).json()))
        self.assertEqual(self.client.get(URL, {"q": "lutero"})["Cache-Control"], "no-store")

    def test_rebuild_and_check_are_idempotent_and_detect_inconsistencies(self):
        self.lutero_world()
        total = SearchDocument.objects.count()
        SearchDocument.objects.filter(kind="person").delete()
        SearchDocument.objects.filter(kind="article").update(title="desatualizado")
        Article.objects.filter(slug="as-95-teses").update(status="draft")  # sem sinais
        check = call_command("search_index", "--check")
        run = SearchIndexRun.objects.first()
        self.assertEqual(run.mode, "check")
        self.assertEqual({p["problem"] for p in run.problems}, {"ausente do índice", "não é mais público"})
        call_command("search_index")
        run = SearchIndexRun.objects.first()
        self.assertEqual((run.mode, run.created, run.removed), ("rebuild", 1, 3))  # artigo, e o tema e a categoria que ficaram sem artigos
        self.assertEqual(SearchDocument.objects.count(), total - 3)
        call_command("search_index")
        self.assertEqual(SearchIndexRun.objects.first().problems, [])  # idempotente
        self.assertIsNone(check)

    def test_admin_diagnostics_admin_only_rebuild_with_audit(self):
        self.lutero_world()
        body = self.admin.get("/api/admin/search/").json()
        self.assertEqual(body["total"], SearchDocument.objects.count())
        self.assertEqual(body["by_kind"]["person"], 1)
        editor = self.client_for(self.staff("Editor"))
        self.assertEqual(editor.get("/api/admin/search/").status_code, 403)
        self.assertEqual(self.admin.post("/api/admin/search/", {"action": "rebuild"}, format="json").json()["code"], "confirmation_required")
        r = self.admin.post("/api/admin/search/", {"action": "rebuild"}, format="json", **CONFIRM)
        self.assertEqual((r.status_code, r.json()["last_run"]["mode"]), (200, "rebuild"))
        from django.contrib.admin.models import LogEntry
        self.assertTrue(LogEntry.objects.filter(change_message__icontains="índice de pesquisa").exists())
