"""Conteúdo do editor editorial: atributos preservados pelo saneamento, referências citadas e proteção contra exclusão."""
from datetime import date

from rest_framework.test import APIClient

from .admin_api.sanitizer import sanitize_html
from .citations import abnt_reference, cited_ids
from .models import AcademicReference, Article
from .test_admin_api import AdminBase


class SanitizerEditorTests(AdminBase):
    def test_keeps_editor_attributes(self):
        html = (
            '<figure class="figure" data-width="40" data-align="right"><img src="/media/a.webp" alt="x"></figure>'
            '<table><tbody><tr><th colwidth="200,0" colspan="2">A</th></tr></tbody></table>'
            '<ol start="4"><li><p>quatro</p></li></ol>'
            '<blockquote class="quote-long"><p>Longa <span class="citation" data-ref-id="3" data-mode="narrative" data-page="19" data-page-end="20" data-locator="cap. 2">Autor (2000)</span></p></blockquote>'
            '<p>Texto<sup class="footnote" data-note="Uma nota" data-ref-id="3"></sup></p>'
        )
        out = sanitize_html(html)
        for piece in ('data-width="40"', 'data-align="right"', 'colwidth="200,0"', 'colspan="2"', 'start="4"', 'class="quote-long"',
                      'class="citation"', 'data-mode="narrative"', 'data-page="19"', 'data-page-end="20"', 'data-locator="cap. 2"',
                      'class="footnote"', 'data-note="Uma nota"'):
            self.assertIn(piece, out)

    def test_rejects_unsafe_or_arbitrary_values(self):
        out = sanitize_html(
            '<figure class="figure outra" data-width="500" data-align="fixed" style="position:fixed" onclick="x()"><img src="https://exemplo.com/a.png"></figure>'
            '<table style="width:9999px"><tbody><tr><td colwidth="1;x" onmouseover="x()">A</td></tr></tbody></table>'
            '<span class="citation" data-ref-id="1 or 1=1" data-mode="outro"><script>x()</script></span>'
            '<sup class="footnote" data-note="n" data-x="y">1</sup><a href="javascript:x()">l</a>'
        )
        for piece in ("data-width", "data-align", "style=", "onclick", "onmouseover", "colwidth", "data-ref-id", "data-mode", "<script", "data-x", "javascript:", "exemplo.com", "outra"):
            self.assertNotIn(piece, out)


class CitationTests(AdminBase):
    def setUp(self):
        super().setUp()
        self.ref = AcademicReference.objects.create(kind="book", authors="ZANETTI, Ana", title="Obra: um subtítulo", place="São Paulo",
                                                    publisher="Editora X", year="2020", notes="anotação interna")
        self.other = AcademicReference.objects.create(kind="web", authors="ALMEIDA, Beto", title="Página", url="https://example.org/p",
                                                      accessed_on=date(2026, 7, 10))
        self.unused = AcademicReference.objects.create(authors="NADA, Zé", title="Não citada")

    def content(self):
        cite = f'<span class="citation" data-ref-id="{self.ref.pk}">(Zanetti, 2020)</span>'
        return f'<p>a {cite} b {cite}<sup class="footnote" data-note="n" data-ref-id="{self.other.pk}"></sup></p>'

    def test_public_article_lists_only_cited_sources_once_in_alphabetical_order(self):
        self.article(content=self.content(), status="published")
        data = APIClient().get("/api/articles/artigo/").json()
        refs = data["cited_references"]
        self.assertEqual([r["id"] for r in refs], [self.other.pk, self.ref.pk])
        self.assertEqual((refs[1]["before"], refs[1]["highlight"]), ("ZANETTI, Ana.", "Obra"))
        self.assertEqual(refs[1]["after"], ": um subtítulo. São Paulo: Editora X, 2020.")
        self.assertEqual(refs[0]["accessed"], "Acesso em: 10 jul. 2026.")
        self.assertNotIn("anotação interna", str(data))

    def test_missing_data_is_not_invented_and_unknown_id_is_ignored(self):
        parts = abnt_reference(self.unused)
        self.assertEqual((parts["before"], parts["highlight"], parts["after"], parts["url"]), ("NADA, Zé.", "Não citada", ".", ""))
        self.assertEqual(cited_ids('<span class="citation" data-ref-id="999999">x</span><p>data-ref-id="5"</p>'), [999999])
        self.article(content='<p><span class="citation" data-ref-id="999999">x</span></p>', status="published")
        self.assertEqual(APIClient().get("/api/articles/artigo/").json()["cited_references"], [])

    def test_preview_and_deletion_protection(self):
        c = self.client_for(self.root)
        preview = c.post("/api/admin/articles/preview/", {"theme": self.theme.pk, "title": "T", "content": self.content()}, format="json")
        self.assertEqual(len(preview.json()["cited_references"]), 2)
        article = self.article(content=self.content())
        self.assertEqual(c.delete(f"/api/admin/references/{self.ref.pk}/").status_code, 409)
        self.assertEqual(c.delete(f"/api/admin/references/{self.other.pk}/").status_code, 409)
        self.assertEqual(c.delete(f"/api/admin/references/{self.unused.pk}/").status_code, 204)
        self.assertEqual(c.get(f"/api/admin/references/{self.ref.pk}/").json()["usage"], 1)
        Article.objects.filter(pk=article.pk).delete()
        self.assertEqual(c.delete(f"/api/admin/references/{self.ref.pk}/").status_code, 204)

    def test_legacy_references_stay_untouched(self):
        legacy = '<div class="references"><h3>Referências</h3><ol><li><p>Fonte antiga</p></li></ol></div>'
        self.article(content=legacy, references="Texto simples antigo", status="published")
        data = APIClient().get("/api/articles/artigo/").json()
        self.assertEqual((data["content"], data["references"], data["cited_references"]), (legacy, "Texto simples antigo", []))


class DuplicateReferenceTests(AdminBase):
    BODY = {"kind": "book", "authors": "AGOSTINHO, Santo", "title": "Confissões", "edition": "1. ed.", "place": "São Paulo",
            "publisher": "Penguin Classics Companhia das Letras", "year": "2017"}

    def setUp(self):
        super().setUp()
        self.c = self.client_for(self.root)

    def post(self, **extra):
        return self.c.post("/api/admin/references/", {**self.BODY, **extra}, format="json")

    def test_identical_second_registration_is_refused_even_with_formatting_differences(self):
        self.assertEqual(self.post().status_code, 201)
        again = self.post(authors="agostinho, santo", edition="1ª ed", year="2017")
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["code"], "duplicate_reference")
        self.assertEqual(len(again.json()["existing"]), 1)
        self.assertEqual(AcademicReference.objects.count(), 1)
        # confirmar "outra edição" não libera um cadastro exatamente igual
        self.assertEqual(self.post(confirm_distinct=True).status_code, 409)
        self.assertEqual(AcademicReference.objects.count(), 1)

    def test_other_edition_translation_or_volume_is_allowed_after_confirmation(self):
        self.post()
        warned = self.post(edition="2. ed.")
        self.assertEqual((warned.status_code, warned.json()["code"]), (409, "similar_reference"))
        for extra in ({"edition": "2. ed."}, {"publisher": "Outra editora", "year": "2004"}, {"volume": "2"}):
            self.assertEqual(self.post(confirm_distinct=True, **extra).status_code, 201, extra)
        self.assertEqual(AcademicReference.objects.count(), 4)

    def test_different_work_of_the_same_author_is_not_flagged(self):
        self.post()
        self.assertEqual(self.post(title="A Cidade de Deus").status_code, 201)

    def test_editing_an_existing_duplicate_is_still_possible_but_not_creating_a_new_one_by_edit(self):
        first = AcademicReference.objects.create(**self.BODY)
        twin = AcademicReference.objects.create(**self.BODY)
        other = AcademicReference.objects.create(**{**self.BODY, "title": "Solilóquios"})
        self.assertEqual(self.c.patch(f"/api/admin/references/{twin.pk}/", {"notes": "ajuste"}, format="json").status_code, 200)
        clash = self.c.patch(f"/api/admin/references/{other.pk}/", {"title": "Confissões"}, format="json")
        self.assertEqual((clash.status_code, clash.json()["code"]), (409, "duplicate_reference"))
        self.assertEqual(AcademicReference.objects.filter(pk__in=[first.pk, twin.pk, other.pk]).count(), 3)

    def test_final_list_shows_identical_registrations_once_but_keeps_distinct_editions(self):
        first = AcademicReference.objects.create(**self.BODY)
        twin = AcademicReference.objects.create(**self.BODY)
        second_edition = AcademicReference.objects.create(**{**self.BODY, "edition": "2. ed."})
        cite = lambda ref: f'<span class="citation" data-ref-id="{ref.pk}">(Agostinho, 2017)</span>'
        self.article(content=f"<p>{cite(first)} {cite(twin)} {cite(second_edition)}</p>", status="published")
        refs = APIClient().get("/api/articles/artigo/").json()["cited_references"]
        self.assertEqual(len(refs), 2)
        self.assertEqual(sorted(sum((r["ids"] for r in refs), [])), sorted([first.pk, twin.pk, second_edition.pk]))
        self.assertEqual(AcademicReference.objects.count(), 3)  # nada foi unido ou apagado
