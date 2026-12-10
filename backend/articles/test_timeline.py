"""Linha do tempo (Etapa C): ordenação cronológica, datas a.C./d.C., precisão e incerteza, filtros, paginação estável,
exposição somente do publicado, coluna lateral, integração com Eventos/Personagens e catálogo publicitário."""
from django.test.utils import CaptureQueriesContext
from django.db import connection

from .models import AdPlacement, Article, Book, EventArticle, EventBook, EventPerson, KnowledgeArea, TimelineEntry
from .test_events import event
from .test_people import PeopleBase, person as _person
from .timeline import century_years, year_range

URL = "/api/timeline/"


def person(**kw):
    """Migration 0014: a cronologia mostra só marcos autorizados. Estes testes (anteriores à 0014) passam a autorizar o
    marco “vida” de cada personagem criado; a visibilidade continua dependendo do status e da data do personagem."""
    obj = _person(**kw)
    TimelineEntry.objects.create(kind="life", person=obj, status="published")
    return obj


def titles(data):
    return [r["title"] for r in data["results"]]


class TimelineTests(PeopleBase):
    def pub(self, title, slug, **kw):
        obj = event(title=title, slug=slug, status="published", **kw)
        TimelineEntry.objects.create(kind="event", event=obj, status="published")  # 0014: marco autorizado
        return obj

    def test_chronological_order_bc_ad_without_year_zero_and_unknown_dates(self):
        self.pub("Um d.C.", "um-dc", start_year=1)
        self.pub("Um a.C.", "um-ac", start_year=-1)
        self.pub("Século I a.C.", "sec-1-ac", start_year=-50, start_precision="century")
        self.pub("Sem data", "sem-data", start_year=None, start_precision="")
        person(name="Agostinho de Hipona", status="published", birth_year=354, birth_precision="year", death_year=430, death_precision="year")
        person(name="Sem datas", slug="sem-datas", status="published")
        data = self.client.get(URL).json()
        self.assertEqual(titles(data), ["Século I a.C.", "Um a.C.", "Um d.C.", "Agostinho de Hipona"])  # desconhecidos não são posicionados
        self.assertEqual(data["results"][1]["date"]["label"], "1 a.C.")
        self.assertEqual(data["results"][2]["date"]["label"], "1 d.C.")
        lifespan = data["results"][3]
        self.assertEqual((lifespan["type"], lifespan["date"]["range"], lifespan["date"]["interval"], lifespan["url"]), ("person", "354 d.C. – 430 d.C.", True, "/personagens/agostinho"))
        scale = self.client.get(f"{URL}scale/").json()
        self.assertEqual(scale["undated"], 2)
        self.assertEqual([c["century"] for c in scale["centuries"]], [-1, 1, 4])
        self.assertEqual(titles(self.client.get(f"{URL}?ordem=recentes").json())[0], "Agostinho de Hipona")

    def test_simultaneous_items_have_deterministic_order(self):
        for title in ("Bravo", "Alfa", "Charlie"):
            self.pub(title, title.lower(), start_year=1517)
        person(name="Alfa", slug="alfa-p", status="published", birth_year=1517, birth_precision="year")
        first = titles(self.client.get(URL).json())
        self.assertEqual(first, ["Alfa", "Alfa", "Bravo", "Charlie"])
        self.assertEqual([r["type"] for r in self.client.get(URL).json()["results"][:2]], ["event", "person"])
        self.assertEqual(first, titles(self.client.get(URL).json()))

    def test_ranges_respect_precision_approximation_and_centuries(self):
        self.pub("Reforma", "reforma", start_year=1550, start_precision="century")  # século XVI inteiro
        self.pub("Década", "decada", start_year=1520, start_precision="decade")
        self.pub("Aproximado", "aprox", start_year=325, start_approx=True)
        self.pub("Intervalo", "intervalo", start_year=325, end_year=451, end_precision="year")
        self.assertEqual(sorted(titles(self.client.get(f"{URL}?de=1525&ate=1530").json())), ["Década", "Reforma"])
        self.assertEqual(titles(self.client.get(f"{URL}?de=1600&ate=1700").json()), ["Reforma"])  # 1600 ainda é século XVI
        self.assertEqual(titles(self.client.get(f"{URL}?de=1601&ate=1700").json()), [])
        self.assertEqual(sorted(titles(self.client.get(f"{URL}?de=330&ate=334").json())), ["Aproximado", "Intervalo"])  # c. 325 admite ±10 anos
        self.assertEqual(titles(self.client.get(f"{URL}?de=400&ate=410").json()), ["Intervalo"])
        self.assertEqual(titles(self.client.get(f"{URL}?seculo=16").json()), ["Reforma", "Década"])
        item = self.client.get(f"{URL}?q=aproximado").json()["results"][0]
        self.assertEqual((item["date"]["label"], item["date"]["approx"], item["date"]["precision"]), ("c. 325 d.C.", True, "year"))
        self.assertEqual(century_years(-1), (-100, -1))
        self.assertEqual(year_range({"seculo": "0"}), (None, None))  # não há século zero
        decades = self.client.get(f"{URL}scale/?seculo=16").json()["decades"]
        self.assertIn({"decade": 1520, "count": 1}, decades)

    def test_combined_filters_published_only_and_stable_pagination(self):
        other = KnowledgeArea.objects.create(name="Filosofia", slug="filosofia")
        a = self.pub("Concílio de Niceia", "niceia", start_year=325, kind="council", period=self.period)
        a.areas.add(self.area)
        self.pub("Concílio de Éfeso", "efeso", start_year=431, kind="council")
        event(title="Rascunho", slug="rascunho", start_year=400)
        p = person(name="Agostinho de Hipona", status="published", period=self.period, birth_year=354, birth_precision="year")
        p.areas.add(other)
        self.assertNotIn("Rascunho", titles(self.client.get(URL).json()))
        self.assertEqual(titles(self.client.get(f"{URL}?tipo=council&periodo=antiguidade-tardia").json()), ["Concílio de Niceia"])
        self.assertEqual(titles(self.client.get(f"{URL}?tipo=personagem").json()), ["Agostinho de Hipona"])
        self.assertEqual(titles(self.client.get(f"{URL}?area=filosofia").json()), ["Agostinho de Hipona"])
        self.assertEqual(titles(self.client.get(f"{URL}?q=CONCILIO&de=400").json()), ["Concílio de Éfeso"])
        for i in range(25):
            self.pub(f"Marco {i:02d}", f"marco-{i}", start_year=1000)
        p1, p2 = self.client.get(f"{URL}?page_size=20").json(), self.client.get(f"{URL}?page_size=20&page=2").json()
        self.assertEqual(p1["count"], 28)
        self.assertEqual(len(set(titles(p1)) & set(titles(p2))), 0)
        self.assertEqual(len(titles(p1)) + len(titles(p2)), 28)
        with CaptureQueriesContext(connection) as ctx:
            self.client.get(f"{URL}?page_size=20")
        self.assertLess(len(ctx.captured_queries), 16)  # sem N+1: número fixo de consultas por página

    def test_related_column_uses_only_real_published_links(self):
        reforma = self.pub("Reforma Protestante", "reforma", start_year=1517)
        lutero = person(name="Martinho Lutero", slug="lutero", status="published", birth_year=1483, birth_precision="year")
        rascunho = person(name="Oculto", slug="oculto")
        EventPerson.objects.create(event=reforma, person=lutero)
        EventPerson.objects.create(event=reforma, person=rascunho)
        art = Article.objects.create(theme=self.theme, title="Artigo publicado", slug="art", excerpt="R", content="<p>x</p>", status="published")
        Article.objects.create(theme=self.theme, title="Rascunho", slug="rasc", excerpt="R", content="<p>x</p>")
        EventArticle.objects.create(event=reforma, article=art)
        book = Book.objects.create(title="Livro", author="A", slug="livro", short_description="x", affiliate_url="https://x.test/a")
        EventBook.objects.create(event=reforma, book=book)
        related = self.client.get(f"{URL}?q=reforma").json()["related"]
        self.assertEqual([p["name"] for p in related["people"]], ["Martinho Lutero"])
        self.assertEqual([a["url"] for a in related["articles"]], ["/artigos/art"])
        self.assertEqual([b["title"] for b in related["books"]], ["Livro"])
        self.assertEqual(self.client.get(f"{URL}?q=lutero").json()["related"]["events"][0]["url"], "/eventos/reforma")
        empty = self.client.get(f"{URL}?q=inexistente").json()
        self.assertEqual((empty["count"], empty["related"]["people"], empty["related"]["articles"]), (0, [], []))

    def test_periods_in_scale_and_home_feed(self):
        self.assertEqual(self.client.get(URL).json()["count"], 0)  # a Home oculta a chamada sem marcos publicados
        self.pub("Concílio de Niceia", "niceia", start_year=325, period=self.period)
        periods = self.client.get(f"{URL}scale/").json()["periods"]
        self.assertEqual([(p["slug"], p["count"]) for p in periods], [("antiguidade-tardia", 1)])

    def test_timeline_ad_position_is_created_disabled_by_catalog(self):
        from .ad_positions import ensure_module_positions
        ensure_module_positions()
        before = AdPlacement.objects.count()
        self.assertEqual(ensure_module_positions(), [])
        ad = AdPlacement.objects.get(key="timeline-01")
        self.assertFalse(ad.active)
        self.assertEqual(AdPlacement.objects.count(), before)
