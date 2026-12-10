"""Refinamento da pesquisa integrada: abrangência (Todos os resultados · Assuntos principais · Expressão exata), níveis de
relevância (assunto principal, título, resumo, texto significativo, menção isolada, associação) e o motivo da
correspondência. Registros fictícios, isolados do teste (exemplo ilustrativo “salvação”)."""
from .models import Article, Theme
from .test_editorial import make_article
from .test_glossary import term
from .test_search import SearchBase


class SearchScopeTests(SearchBase):
    def setUp(self):
        super().setUp()
        self.salv = Theme.objects.create(category=self.hist, name="Doutrina da Salvação", slug="doutrina-da-salvacao")
        mk = lambda slug, title, theme=None, excerpt="Estudo.", content="<p>Texto neutro.</p>", **kw: make_article(
            theme or self.reforma, title=title, slug=slug, excerpt=excerpt, content=content, **kw)
        self.a = {
            "titulo": mk("a1", "A salvação em Paulo", self.salv),
            "tema": mk("a2", "Graça e fé", self.salv),
            "resumo": mk("a3", "Cartas pastorais", excerpt="Um estudo sobre a salvação nas cartas."),
            "significativo": mk("a4", "Vida comunitária", content="<p>A salvação… salvação; e, de novo, salvação.</p>"),
            "isolado": mk("a5", "Liturgia antiga", content="<p>Menciona a salvação uma única vez.</p>"),
            "repeticao": mk("a6", "Texto repetitivo", content="<p>" + "salvação " * 60 + "</p>"),
        }
        mk("rasc", "Salvação (rascunho)", self.salv, status="draft")
        self.term = term("Soteriologia", slug="soteriologia", synonyms="Doutrina da salvação", status="published")

    def titles(self, body):
        return [r["title"] for r in body["results"]]

    def test_all_results_keep_full_coverage_ordered_by_relevance_levels(self):
        body = self.search("salvacao", por_pagina=50)
        titles = self.titles(body)
        self.assertEqual(body["scope"], "")
        self.assertEqual(body["count"], 9)  # 6 artigos + termo + o próprio tema + a categoria (por associação); nunca o rascunho
        self.assertNotIn("Salvação (rascunho)", titles)
        pos = {k: titles.index(a.title) for k, a in self.a.items()}
        self.assertEqual(titles[0], "A salvação em Paulo")  # título
        self.assertLess(pos["tema"], pos["resumo"])  # assunto principal > resumo
        self.assertLess(pos["resumo"], pos["significativo"])  # resumo > texto significativo
        self.assertLess(pos["significativo"], pos["isolado"])  # significativo > menção isolada
        self.assertLess(pos["resumo"], pos["repeticao"])  # repetir 60 vezes não sobe além do nível “significativo”
        reasons = {r["title"]: r["match"] for r in body["results"]}
        self.assertEqual(reasons["História da Igreja"], "Encontrado por associação")
        self.assertEqual(titles[-1], "História da Igreja")  # relacionamento: relevância complementar
        self.assertEqual(reasons["A salvação em Paulo"], "Correspondência no título")
        self.assertEqual(reasons["Graça e fé"], "Correspondência no tema")
        self.assertEqual(reasons["Cartas pastorais"], "Correspondência no resumo")
        self.assertEqual(reasons["Liturgia antiga"], "Encontrado no conteúdo")
        self.assertEqual(reasons["Soteriologia"], "Correspondência nos sinônimos")
        snippet = next(r for r in body["results"] if r["title"] == "Liturgia antiga")["snippet"]
        self.assertIn(["salvação", True], snippet)  # destaque preservado

    def test_main_subjects_exclude_body_only_mentions_and_associations(self):
        body = self.search("salvação", abrangencia="principais", por_pagina=50)
        self.assertEqual(set(self.titles(body)), {"A salvação em Paulo", "Graça e fé", "Cartas pastorais", "Soteriologia", "Doutrina da Salvação"})
        self.assertEqual(sum(t["count"] for t in body["tabs"]), body["count"])  # contagens reais no modo
        pages = [self.titles(self.search("salvacao", abrangencia="principais", por_pagina=2, pagina=n)) for n in (1, 2)]
        self.assertEqual(sum(len(p) for p in pages), 4)  # 5 resultados, 2 por página: páginas 1 e 2
        self.assertEqual(len(set(pages[0] + pages[1])), 4)  # paginação estável, sem repetição
        both = self.search("salvacao", abrangencia="principais", tema="doutrina-da-salvacao")
        self.assertEqual(set(self.titles(both)), {"A salvação em Paulo", "Graça e fé", "Doutrina da Salvação"})  # filtros combinados (o próprio tema incluso)
        # associação só em “Todos os resultados”
        self.lutero_world()
        worms = "Dieta de Worms"
        self.assertIn(worms, self.titles(self.search("lutero", por_pagina=50)))
        self.assertNotIn(worms, self.titles(self.search("lutero", abrangencia="principais", por_pagina=50)))
        self.assertIn("Martinho Lutero", self.titles(self.search("lutero", abrangencia="principais")))

    def test_exact_expression_same_order_whole_words_no_expansion(self):
        self.assertEqual(self.titles(self.search("salvacao em paulo", abrangencia="exata")), ["A salvação em Paulo"])  # sem acento
        self.assertEqual(self.search("paulo em salvação", abrangencia="exata")["count"], 0)  # outra ordem
        self.assertEqual(self.search("salva", abrangencia="exata")["count"], 0)  # só palavras inteiras
        self.assertEqual(self.search("salvacao em paolo", abrangencia="exata")["count"], 0)  # sem grafia semelhante
        single = self.titles(self.search("salvação", abrangencia="exata", por_pagina=50))
        self.assertNotIn("Graça e fé", single)  # sem expansão por tema/associação
        self.assertIn("Soteriologia", single)  # sinônimo cadastrado contém a expressão literal
        self.assertIn("Liturgia antiga", single)
        phrase = self.search("doutrina da salvacao", abrangencia="exata")
        self.assertEqual(self.titles(phrase), ["Doutrina da Salvação", "Soteriologia"])  # título exato antes do sinônimo
        body = self.search("uma única vez", abrangencia="exata")
        self.assertEqual(self.titles(body), ["Liturgia antiga"])
        self.assertIn(["uma única vez", True], body["results"][0]["snippet"])  # expressão destacada inteira
        self.assertEqual(body["results"][0]["match"], "Encontrado no conteúdo")

    def test_scopes_respect_publication_and_invalid_values(self):
        art = self.a["titulo"]
        art.status = "draft"
        art.save()
        for scope in ("", "principais", "exata"):
            with self.subTest(scope=scope):
                self.assertNotIn("A salvação em Paulo", self.titles(self.search("salvacao", abrangencia=scope, por_pagina=50)))
        Article.objects.filter(pk=self.a["tema"].pk).update(status="draft")  # mesmo sem sinal, o original prevalece
        self.assertNotIn("Graça e fé", self.titles(self.search("salvacao", abrangencia="principais", por_pagina=50)))
        self.assertEqual(self.search("salvacao", abrangencia="qualquer")["scope"], "")  # valor inválido = padrão
        suggest = self.client.get("/api/search/suggest/", {"q": "salva"}).json()["results"]
        self.assertNotIn("Graça e fé", [s["title"] for s in suggest])  # sugestões sem rascunhos
